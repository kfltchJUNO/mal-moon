import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { loadAchievementContext, evaluateNewlyUnlocked } from "@/lib/achievementUnlock";
import { BESTIARY_NAME_BY_TYPE } from "@/lib/bestiary";
import {
  GameRequestError,
  assertSpawnAccessible,
  assertSpawnNotOnCooldown,
  markSpawnKilled,
  resolveSpawn,
  spawnKillsRef,
} from "@/lib/serverSpawn";
import { spawnKey } from "@/lib/spawnRules";
import { addDailyQuestProgress } from "@/lib/dailyQuestServer";
import { damageDealtAgainst, type QuickBattleStateDoc } from "@/lib/quickBattleState";
import type { TrackProgressDoc } from "@/types/trackProgress";

// 15단계(도전 과제/도감) — 커먼몹(일필휘지전) 처치 전용 기록 엔드포인트.
//
// /api/battle/result(네임드)와 달리 별도 라우트로 분리한 이유: 커먼몹은 몬스터 HP를 클라이언트가
// 로컬로 들고 있다가(QuickBattlePanel) 이번 답변의 데미지를 서버 응답으로 받은 "이후"에야
// "이 답변이 마지막 타격이었는지" 알 수 있다 — 그래서 "정답 처리 → 데미지 확인 → HP<=0이면 이
// 엔드포인트 별도 호출"로 분리했다.
//
// 서버 권위 판정(P0 보안 수정): 예전엔 클라이언트가 보낸 monsterType을 그대로 믿어서 요청만으로
// 처치 수/도감/업적을 올릴 수 있었다. 이제는 스폰 포인트를 받아 몬스터 종류를 맵 데이터에서 직접
// 읽고, /api/quickBattle/answer가 쌓아둔 누적 데미지가 그 몬스터의 최대 HP에 도달했을 때만
// 처치로 인정한다. 처치된 스폰 포인트는 리스폰 시간 동안 다시 기록할 수 없다(중복 처치 방지).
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

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const adminDb = getAdminDb();
  const comboRef = adminDb.collection("users").doc(uid).collection("comboState").doc("quickBattle");
  const killsRef = spawnKillsRef(adminDb, uid);

  let result;
  try {
    const spawn = await resolveSpawn(adminDb, body.mapId, body.spawnIndex, "common");
    const key = spawnKey(spawn.mapId, spawn.spawnIndex);
    const monsterType = spawn.point.monsterType;

    result = await adminDb.runTransaction(async (tx) => {
      const { trackProgressRef, progress: initialProgress } = await resolveActiveTrackContext(tx, adminDb, uid);
      assertSpawnAccessible(spawn, initialProgress.level);
      const now = Date.now();
      await assertSpawnNotOnCooldown(tx, killsRef, spawn, now);

      const comboSnap = await tx.get(comboRef);
      const state = (comboSnap.data() ?? { comboCount: 0, lastEventAt: 0 }) as QuickBattleStateDoc;
      if (damageDealtAgainst(state, key) < spawn.point.maxHp) {
        throw new GameRequestError("처치가 확인되지 않은 몬스터입니다.", 400);
      }

      const achievementContext = await loadAchievementContext(tx, adminDb, trackProgressRef);
      const defeatedMonsterRef = trackProgressRef.collection("defeatedMonsters").doc(monsterType);
      const defeatedMonsterSnap = await tx.get(defeatedMonsterRef);

      const progress: TrackProgressDoc = {
        ...initialProgress,
        monstersDefeatedCount: initialProgress.monstersDefeatedCount + 1,
      };

      if (!defeatedMonsterSnap.exists) {
        tx.set(defeatedMonsterRef, {
          name: BESTIARY_NAME_BY_TYPE[monsterType] ?? monsterType,
          firstDefeatedAt: now,
        });
      }

      const unlockedAchievements = evaluateNewlyUnlocked(
        achievementContext,
        {
          level: progress.level,
          wordsCreatedCount: progress.wordsCreatedCount,
          monstersDefeatedCount: progress.monstersDefeatedCount,
        },
        { won: true }
      );
      unlockedAchievements.forEach((a) => {
        tx.set(trackProgressRef.collection("unlockedAchievements").doc(a.id), { unlockedAt: now });
      });

      tx.set(trackProgressRef, { monstersDefeatedCount: progress.monstersDefeatedCount }, { merge: true });
      tx.set(comboRef, { damageDealt: 0 }, { merge: true });
      markSpawnKilled(tx, killsRef, spawn, now);
      addDailyQuestProgress(tx, trackProgressRef, { monstersDefeated: 1 });

      return { monstersDefeatedCount: progress.monstersDefeatedCount, unlockedAchievements };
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
