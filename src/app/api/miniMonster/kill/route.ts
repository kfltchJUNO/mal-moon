import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { nextComboCount, rollMiniMonsterDrop } from "@/lib/comboState";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { TIER_ORDER, type JamoTier } from "@/types/jamo";

// 사용자가 명시한 "일정 시간(2초) 내 다음 처치 없으면 콤보 리셋" 그대로
const MINI_MONSTER_COMBO_WINDOW_MS = 2000;

interface ComboStateDoc {
  comboCount: number;
  lastEventAt: number;
}

interface MiniMonsterKillRequest {
  tier: JamoTier;
}

function isValidBody(body: unknown): body is MiniMonsterKillRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (TIER_ORDER as string[]).includes(b.tier as string);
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
  const { tier } = body;

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  // comboState는 quickBattle/answer와 동일한 이유로 계정 단위(users/{uid})에 그대로 둔다.
  const comboRef = userRef.collection("comboState").doc("miniMonster");

  let result;
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): inkDroplets는 trackProgress/{track} 하위로 이전.
      const { trackProgressRef } = await resolveActiveTrackContext(tx, adminDb, uid);
      const dropletRef = trackProgressRef.collection("inkDroplets").doc(tier);

      const comboSnap = await tx.get(comboRef);
      const stored = comboSnap.exists ? (comboSnap.data() as ComboStateDoc) : { comboCount: 0, lastEventAt: 0 };

      const now = Date.now();
      // 클릭 한 번 = 항상 유효한 처치 이벤트(success=true) — 마지막 처치 시각 기준으로만 콤보 유지/리셋 판단
      const comboCount = nextComboCount(stored.comboCount, stored.lastEventAt, now, MINI_MONSTER_COMBO_WINDOW_MS, true);
      const { dropAmount, isJackpot } = rollMiniMonsterDrop(comboCount);

      tx.set(dropletRef, { count: FieldValue.increment(dropAmount) }, { merge: true });
      tx.set(comboRef, { comboCount, lastEventAt: now }, { merge: true });

      return { dropAmount, isJackpot, tier };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
