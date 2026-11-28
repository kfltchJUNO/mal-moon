import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { gradeAnswer } from "@/lib/srs";
import { computeQuickBattleDamage } from "@/lib/quickBattle";
import { nextComboCount } from "@/lib/comboState";
import { rollJamoDrop } from "@/lib/jamo";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { jamoInventoryDocId, TIER_ORDER, type JamoTier } from "@/types/jamo";
import type { VocabProgress } from "@/types/vocab";

// 문제 하나가 화면에 떠 있는 동안 답하면 "연속"으로 인정하는 여유 — 미니몹(2초)보다 넉넉하게 잡음
const QUICK_BATTLE_COMBO_WINDOW_MS = 5000;

interface ComboStateDoc {
  comboCount: number;
  lastEventAt: number;
}

interface QuickBattleAnswerRequest {
  itemId: string;
  isCorrect: boolean;
  responseTimeMs: number;
  jamoDropTier: JamoTier;
}

function isValidBody(body: unknown): body is QuickBattleAnswerRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.itemId === "string" &&
    b.itemId.length > 0 &&
    typeof b.isCorrect === "boolean" &&
    typeof b.responseTimeMs === "number" &&
    b.responseTimeMs >= 0 &&
    (TIER_ORDER as string[]).includes(b.jamoDropTier as string)
  );
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!idToken) {
    return NextResponse.json({ error: "인증 토큰이 없습니다." }, { status: 401 });
  }

  let uid: string;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "유효하지 않은 토큰입니다." }, { status: 401 });
  }

  const body: unknown = await req.json();
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const { itemId, isCorrect, responseTimeMs, jamoDropTier } = body;

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  // 12.19단계(API 전환): vocabProgress/jamoInventory는 trackProgress/{track} 하위로 이전.
  // comboState는 방어 검증용 서버 전용 상태라 트랙과 무관하게 계정 단위(users/{uid})에 그대로
  // 둔다 — 요청 범위(jamoInventory/inkDroplets/inventory/vocabProgress 4종)에 포함되지 않았고,
  // 콤보 유효 시간이 2~5초에 불과해 트랙을 넘나들며 악용할 실익도 없다.
  const comboRef = userRef.collection("comboState").doc("quickBattle");

  let result;
  try {
    result = await adminDb.runTransaction(async (tx) => {
      const { trackProgressRef } = await resolveActiveTrackContext(tx, adminDb, uid);
      const progressRef = trackProgressRef.collection("vocabProgress").doc(itemId);
      const [comboSnap, progressSnap] = await Promise.all([tx.get(comboRef), tx.get(progressRef)]);
      const stored = comboSnap.exists ? (comboSnap.data() as ComboStateDoc) : { comboCount: 0, lastEventAt: 0 };

      const now = Date.now();
      // 클라이언트가 보낸 comboCount는 신뢰하지 않고, 서버에 저장된 이전 콤보/시각 기준으로 재계산
      const comboCount = nextComboCount(stored.comboCount, stored.lastEventAt, now, QUICK_BATTLE_COMBO_WINDOW_MS, isCorrect);
      // 반응속도 기반 데미지도 서버가 계산 — 클라이언트는 결과만 받는다
      const damage = isCorrect ? computeQuickBattleDamage(responseTimeMs) : 0;
      const dropResult = isCorrect ? rollJamoDrop(jamoDropTier, comboCount) : null;

      // 승패와 무관하게 SRS는 항상 기록(오답도 복습 대상이 되어야 함)
      const prevProgress = progressSnap.exists ? (progressSnap.data() as VocabProgress) : undefined;
      const graded = gradeAnswer(prevProgress, isCorrect);
      tx.set(progressRef, graded, { merge: true });

      tx.set(comboRef, { comboCount, lastEventAt: now }, { merge: true });

      if (dropResult) {
        const jamoRef = trackProgressRef.collection("jamoInventory").doc(jamoInventoryDocId(dropResult.tier, dropResult.jamo));
        tx.set(jamoRef, { count: FieldValue.increment(1) }, { merge: true });
      }

      return { damage, comboCount, dropResult };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
