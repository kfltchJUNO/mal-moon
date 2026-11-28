import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { gradeAnswer } from "@/lib/srs";
import { computeCombatPower } from "@/lib/combatPower";
import { computeSkillBonus } from "@/lib/skills";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { effectiveMaxHp } from "@/lib/traits";
import { rollJamoDrop } from "@/lib/jamo";
import { buildLeaderboardStats } from "@/lib/leaderboard";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { loadAchievementContext, evaluateNewlyUnlocked, type UnlockedAchievementResult } from "@/lib/achievementUnlock";
import { BESTIARY_NAME_BY_TYPE } from "@/lib/bestiary";
import { simulateNamedBattle } from "@/lib/battleVerification";
import { addDailyQuestProgress } from "@/lib/dailyQuestServer";
import {
  BATTLE_SESSION_MAX_AGE_MS,
  MAX_BATTLE_TURNS,
  MIN_TURN_INTERVAL_MS,
  battleSessionRef,
  type BattleSessionDoc,
} from "@/lib/battleSession";
import { GameRequestError, loadAnswerChecker, markSpawnKilled, spawnKillsRef } from "@/lib/serverSpawn";
import type { EquipmentDoc } from "@/types/equipment";
import {
  applyExpAndLevel,
  applyExpPenalty,
  computeBattleReward,
  computeDefeatPenalty,
  computeForcedDefeatPenalty,
  outfitTierForLevel,
} from "@/lib/leveling";
import type { TrackProgressDoc } from "@/types/trackProgress";
import { jamoInventoryDocId, type JamoTier } from "@/types/jamo";
import type { VocabProgress } from "@/types/vocab";

// 서버 권위 전투 결과(P0 보안 수정): 예전엔 클라이언트가 보낸 outcome("win")/monsterLevel/
// jamoDropTier/정답 여부를 그대로 믿어서, 요청 하나만으로 무한한 경험치·골드·최상급 자모를
// 만들어낼 수 있었다. 이제 클라이언트는 /api/battle/start로 받은 battleId와 "턴마다 고른 답"만
// 보내고, 서버가 (1) 정답 여부를 vocabulary_items로 재채점하고 (2) 세션에 고정된 몬스터 스탯과
// 서버가 계산한 플레이어 스탯으로 전투를 재현해(battleVerification.ts) 승패를 스스로 판정한다.
interface BattleTurnInput {
  itemId: string;
  choice: string | null;
  critical: boolean;
}

interface BattleResultRequest {
  battleId: string;
  turns: BattleTurnInput[];
}

function isValidBody(body: unknown): body is BattleResultRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.battleId !== "string" || b.battleId.length === 0) return false;
  if (!Array.isArray(b.turns) || b.turns.length === 0 || b.turns.length > MAX_BATTLE_TURNS) return false;
  return b.turns.every((turn) => {
    if (!turn || typeof turn !== "object") return false;
    const t = turn as Record<string, unknown>;
    return (
      typeof t.itemId === "string" &&
      t.itemId.length > 0 &&
      t.itemId.length <= 200 &&
      (t.choice === null || typeof t.choice === "string") &&
      typeof t.critical === "boolean"
    );
  });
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

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  const sessionRef = battleSessionRef(adminDb, uid);
  const answers = await loadAnswerChecker(adminDb);
  if (!body.turns.every((turn) => answers.isKnownItem(turn.itemId))) {
    return NextResponse.json({ error: "알 수 없는 문제가 포함돼 있습니다." }, { status: 400 });
  }
  // 정답 여부는 서버가 다시 채점 — 크리티컬은 시간/확률 기반이라 재현할 수 없어 클라이언트 값을
  // 받되, 정답인 공격 턴에서만 인정한다(simulateNamedBattle 참고).
  const turns = body.turns.map((turn) => ({
    itemId: turn.itemId,
    correct: answers.isCorrect(turn.itemId, turn.choice),
    critical: turn.critical,
  }));

  let result;
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): 활성 캐릭터의 트랙을 해석 — 이후 모든 진행도 읽기/쓰기는
      // trackProgressRef(users/{uid}/trackProgress/{track}) 기준으로 이뤄진다.
      const { track, characterId, userSnap, trackProgressRef, progress: initialProgress } =
        await resolveActiveTrackContext(tx, adminDb, uid);

      const sessionSnap = await tx.get(sessionRef);
      const session = sessionSnap.data() as BattleSessionDoc | undefined;
      if (!session || session.battleId !== body.battleId) {
        throw new GameRequestError("진행 중인 전투가 아닙니다.", 409);
      }
      if (session.track !== track) {
        throw new GameRequestError("전투 도중 캐릭터가 바뀌었습니다.", 409);
      }
      const now = Date.now();
      const elapsedMs = now - session.startedAt;
      if (elapsedMs > BATTLE_SESSION_MAX_AGE_MS) {
        throw new GameRequestError("전투 시간이 만료됐습니다.", 409);
      }
      if (elapsedMs < (turns.length - 1) * MIN_TURN_INTERVAL_MS) {
        throw new GameRequestError("비정상적으로 빠른 전투 기록입니다.", 400);
      }
      const monster = session.point;

      // 장착 장비 보너스는 승패 재현(공격력/최대 HP)과 레벨업 시 전투력 재계산 양쪽에 필요하다.
      const equippedIds = Object.values(initialProgress.equippedItems).filter((id): id is string => !!id);
      const catalogSnaps = await Promise.all(equippedIds.map((id) => tx.get(adminDb.collection("equipment").doc(id))));
      const catalog: Record<string, EquipmentDoc> = {};
      catalogSnaps.forEach((snap, i) => {
        if (snap.exists) catalog[equippedIds[i]] = snap.data() as EquipmentDoc;
      });

      // vocabProgress도 trackProgress 하위로 이전(12.19단계) — 트랙별 SRS 진행도 분리.
      const progressTargets = turns.map((turn) => ({
        turn,
        ref: trackProgressRef.collection("vocabProgress").doc(turn.itemId),
      }));
      const progressSnaps = await Promise.all(progressTargets.map(({ ref }) => tx.get(ref)));

      // 15단계(도전 과제/도감): 트랜잭션 read/write 순서 제약상 나머지 로직보다 먼저 읽어둔다.
      const achievementContext = await loadAchievementContext(tx, adminDb, trackProgressRef);
      const defeatedMonsterRef = trackProgressRef.collection("defeatedMonsters").doc(monster.monsterType);
      const defeatedMonsterSnap = await tx.get(defeatedMonsterRef);

      const effectiveStats = applyEquipmentBonus(
        initialProgress.baseStats,
        computeEquipmentBonus(initialProgress.equippedItems, catalog)
      );
      const simulation = simulateNamedBattle(turns, {
        playerAttack: effectiveStats.attack,
        playerMaxHp: effectiveMaxHp(effectiveStats.maxHp, initialProgress.traits.vitality),
        monsterMaxHp: monster.maxHp,
        monsterAttack: monster.attack,
        focusStat: initialProgress.traits.focus,
        guardMercyChance: computeSkillBonus(initialProgress.learnedSkills, "guardMercyChance"),
      });
      if (!simulation.valid) {
        throw new GameRequestError(simulation.reason, 400);
      }
      const outcome = simulation.outcome;

      let progress: TrackProgressDoc = initialProgress;
      const expBefore = progress.exp;
      const goldBefore = progress.gold;
      let leveledUp = false;
      let jamoDropped: { jamo: string; tier: JamoTier } | null = null;
      let outfitGiftTier: number | null = null;
      let unlockedAchievements: UnlockedAchievementResult[] = [];

      if (outcome === "win") {
        const goldBonus = computeSkillBonus(progress.learnedSkills, "goldBonus");
        const reward = computeBattleReward(monster.level);
        const gold = Math.round(reward.gold * (1 + goldBonus));
        progress = { ...progress, gold: progress.gold + gold };
        const levelBefore = progress.level;
        const levelResult = applyExpAndLevel(progress, reward.exp);
        progress = levelResult.user;
        leveledUp = levelResult.leveledUp;
        if (leveledUp) {
          // 레벨업으로 baseStats가 올랐으니 장비 보너스도 다시 얹어서 combatPower를 재계산한다
          const bonus = computeEquipmentBonus(progress.equippedItems, catalog);
          const leveledStats = applyEquipmentBonus(progress.baseStats, bonus);
          progress = { ...progress, combatPower: computeCombatPower(leveledStats, progress.traits) };

          // 11단계: 레벨 5/10을 이 배틀에서 새로 넘겼으면(자모비 선물 이벤트), 활성 캐릭터 문서에
          // pendingOutfitTier를 기록해둔다 — 실제 outfitTier 반영은 다음 마을 진입 시 자모비 대사가
          // 끝난 뒤(claim-outfit-gift API)에만 일어난다. 이미 그 이상 지급/대기 중이면 다시 안 씀.
          const newOutfitTier = outfitTierForLevel(progress.level);
          if (newOutfitTier > outfitTierForLevel(levelBefore)) {
            const charRef = userRef.collection("characters").doc(characterId);
            const charSnap = await tx.get(charRef);
            if (charSnap.exists) {
              const charData = charSnap.data() as { outfitTier?: number; pendingOutfitTier?: number | null };
              const currentOutfitTier = charData.outfitTier ?? 1;
              const currentPending = charData.pendingOutfitTier ?? null;
              if (newOutfitTier > currentOutfitTier && (currentPending === null || newOutfitTier > currentPending)) {
                tx.set(charRef, { pendingOutfitTier: newOutfitTier }, { merge: true });
                outfitGiftTier = newOutfitTier;
              }
            }
          }
        }

        // 자모 드랍: 몬스터 처치당 1회 굴림, 인정된 크리티컬 횟수만큼 확률 보너스(lib/jamo.ts).
        jamoDropped = rollJamoDrop(monster.jamoDropTier, simulation.criticalCount);
        if (jamoDropped) {
          const jamoRef = trackProgressRef
            .collection("jamoInventory")
            .doc(jamoInventoryDocId(jamoDropped.tier, jamoDropped.jamo));
          tx.set(jamoRef, { count: FieldValue.increment(1) }, { merge: true });
        }

        // 15단계(도전 과제/도감): 네임드 몬스터 처치 누적 카운트 + "처음 잡은 종"이면 도감 기록.
        progress = { ...progress, monstersDefeatedCount: progress.monstersDefeatedCount + 1 };
        if (!defeatedMonsterSnap.exists) {
          tx.set(defeatedMonsterRef, {
            name: BESTIARY_NAME_BY_TYPE[monster.monsterType] ?? monster.monsterType,
            firstDefeatedAt: now,
          });
        }

        unlockedAchievements = evaluateNewlyUnlocked(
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

        // 명예의 전당(전투왕/성장왕) — 승리 시점(레벨업 포함)마다 공개 통계 문서 동기화.
        const identity = userSnap.data() as { nickname?: string | null; discriminator?: string | null } | undefined;
        tx.set(
          adminDb.collection("leaderboardStats").doc(uid),
          buildLeaderboardStats(
            { nickname: identity?.nickname ?? null, discriminator: identity?.discriminator ?? null },
            progress
          ),
          { merge: true }
        );

        // 처치한 스폰 포인트는 리스폰 시간 동안 다시 전투를 시작할 수 없다(serverSpawn.ts).
        markSpawnKilled(
          tx,
          spawnKillsRef(adminDb, uid),
          { mapId: session.mapId, spawnIndex: session.spawnIndex, requiredLevel: session.requiredLevel, point: monster },
          now
        );
      } else {
        // 강제 조우 패배는 exp 비율 감소, 그 외 일반 패배는 기존 고정 페널티
        const penalty = session.forced
          ? computeForcedDefeatPenalty(progress.exp)
          : computeDefeatPenalty(monster.level);
        progress = applyExpPenalty(progress, penalty.exp);
      }

      tx.set(trackProgressRef, progress, { merge: true });
      tx.delete(sessionRef);
      // 23단계(일일 퀘스트): 서버가 재채점한 정답 수 + 승리면 처치 1.
      addDailyQuestProgress(tx, trackProgressRef, {
        correctAnswers: turns.filter((turn) => turn.correct).length,
        monstersDefeated: outcome === "win" ? 1 : 0,
      });

      // 승패와 무관하게 SRS 기록은 항상 남긴다 — 틀린 문제는 오답으로 기록되어야 다음 복습에 반영됨
      progressTargets.forEach(({ turn, ref }, i) => {
        const prev = progressSnaps[i].exists ? (progressSnaps[i].data() as VocabProgress) : undefined;
        tx.set(ref, gradeAnswer(prev, turn.correct), { merge: true });
      });

      return {
        outcome,
        progress,
        leveledUp,
        expChange: progress.exp - expBefore,
        goldChange: progress.gold - goldBefore,
        jamoDropped,
        outfitGiftTier,
        unlockedAchievements,
      };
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

  return NextResponse.json({
    outcome: result.outcome,
    level: result.progress.level,
    exp: result.progress.exp,
    gold: result.progress.gold,
    leveledUp: result.leveledUp,
    expChange: result.expChange,
    goldChange: result.goldChange,
    traitPoints: result.progress.traitPoints,
    skillPoints: result.progress.skillPoints,
    combatPower: result.progress.combatPower,
    jamoDropped: result.jamoDropped,
    outfitGiftTier: result.outfitGiftTier,
    monstersDefeatedCount: result.progress.monstersDefeatedCount,
    unlockedAchievements: result.unlockedAchievements,
  });
}
