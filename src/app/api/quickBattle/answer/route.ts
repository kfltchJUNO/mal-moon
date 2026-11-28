import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { gradeAnswer } from "@/lib/srs";
import { computeQuickBattleDamage } from "@/lib/quickBattle";
import { nextComboCount } from "@/lib/comboState";
import { rollJamoDrop } from "@/lib/jamo";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import {
  GameRequestError,
  assertSpawnAccessible,
  assertSpawnNotOnCooldown,
  loadAnswerChecker,
  resolveSpawn,
  spawnKillsRef,
} from "@/lib/serverSpawn";
import { spawnKey } from "@/lib/spawnRules";
import { addDailyQuestProgress } from "@/lib/dailyQuestServer";
import { MIN_QUICK_ANSWER_INTERVAL_MS, damageDealtAgainst, type QuickBattleStateDoc } from "@/lib/quickBattleState";
import { jamoInventoryDocId } from "@/types/jamo";
import type { VocabProgress } from "@/types/vocab";

// 문제 하나가 화면에 떠 있는 동안 답하면 "연속"으로 인정하는 여유 — 미니몹(2초)보다 넉넉하게 잡음
const QUICK_BATTLE_COMBO_WINDOW_MS = 5000;

// 서버 권위 판정(P0 보안 수정): 예전엔 정답 여부(isCorrect)와 드랍 티어(jamoDropTier)를 클라이언트
// 값 그대로 받아, 요청만 반복하면 어떤 티어의 자모든 무제한으로 얻을 수 있었다. 이제 클라이언트는
// "어느 스폰 포인트와 싸우는지 + 고른 답"만 보내고, 정답 채점/드랍 티어/누적 데미지는 서버가 정한다.
interface QuickBattleAnswerRequest {
  itemId: string;
  choice: string | null;
  responseTimeMs: number;
  mapId: string;
  spawnIndex: number;
}

function isValidBody(body: unknown): body is QuickBattleAnswerRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.itemId === "string" &&
    b.itemId.length > 0 &&
    (b.choice === null || typeof b.choice === "string") &&
    typeof b.responseTimeMs === "number" &&
    b.responseTimeMs >= 0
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

  const body: unknown = await req.json().catch(() => null);
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const { itemId, choice, responseTimeMs } = body;

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  // comboState는 방어 검증용 서버 전용 상태라 트랙과 무관하게 계정 단위(users/{uid})에 둔다.
  const comboRef = userRef.collection("comboState").doc("quickBattle");

  let result;
  try {
    const spawn = await resolveSpawn(adminDb, body.mapId, body.spawnIndex, "common");
    const answers = await loadAnswerChecker(adminDb);
    if (!answers.isKnownItem(itemId)) {
      throw new GameRequestError("알 수 없는 문제입니다.", 400);
    }
    const isCorrect = answers.isCorrect(itemId, choice);
    const key = spawnKey(spawn.mapId, spawn.spawnIndex);

    result = await adminDb.runTransaction(async (tx) => {
      const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);
      assertSpawnAccessible(spawn, progress.level);
      const progressRef = trackProgressRef.collection("vocabProgress").doc(itemId);
      const [comboSnap, progressSnap] = await Promise.all([tx.get(comboRef), tx.get(progressRef)]);
      const now = Date.now();
      await assertSpawnNotOnCooldown(tx, spawnKillsRef(adminDb, uid), spawn, now);

      const stored: QuickBattleStateDoc = comboSnap.exists
        ? (comboSnap.data() as QuickBattleStateDoc)
        : { comboCount: 0, lastEventAt: 0 };
      if (now - stored.lastEventAt < MIN_QUICK_ANSWER_INTERVAL_MS) {
        throw new GameRequestError("답변이 너무 빠릅니다.", 429);
      }
      const damageSoFar = damageDealtAgainst(stored, key);
      if (damageSoFar >= spawn.point.maxHp) {
        throw new GameRequestError("이미 쓰러뜨린 몬스터입니다.", 409);
      }

      // 클라이언트가 보낸 comboCount는 신뢰하지 않고, 서버에 저장된 이전 콤보/시각 기준으로 재계산
      const comboCount = nextComboCount(stored.comboCount, stored.lastEventAt, now, QUICK_BATTLE_COMBO_WINDOW_MS, isCorrect);
      // 반응속도 기반 데미지(15~30) — 반응속도 자체는 클라이언트 측정값이라 데미지 상한만 보장된다.
      const damage = isCorrect ? computeQuickBattleDamage(responseTimeMs) : 0;
      const dropResult = isCorrect ? rollJamoDrop(spawn.point.jamoDropTier, comboCount) : null;

      // 승패와 무관하게 SRS는 항상 기록(오답도 복습 대상이 되어야 함)
      const prevProgress = progressSnap.exists ? (progressSnap.data() as VocabProgress) : undefined;
      tx.set(progressRef, gradeAnswer(prevProgress, isCorrect), { merge: true });

      const nextState: QuickBattleStateDoc = {
        comboCount,
        lastEventAt: now,
        targetSpawnKey: key,
        damageDealt: damageSoFar + damage,
      };
      tx.set(comboRef, nextState, { merge: true });

      if (dropResult) {
        const jamoRef = trackProgressRef.collection("jamoInventory").doc(jamoInventoryDocId(dropResult.tier, dropResult.jamo));
        tx.set(jamoRef, { count: FieldValue.increment(1) }, { merge: true });
      }
      addDailyQuestProgress(tx, trackProgressRef, { correctAnswers: isCorrect ? 1 : 0 });

      return { correct: isCorrect, damage, comboCount, dropResult };
    });
  } catch (err) {
    if (err instanceof GameRequestError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
