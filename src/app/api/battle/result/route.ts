import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { gradeAnswer } from "@/lib/srs";
import { computeCombatPower } from "@/lib/combatPower";
import { computeSkillBonus } from "@/lib/skills";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { rollJamoDrop } from "@/lib/jamo";
import { buildLeaderboardStats } from "@/lib/leaderboard";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { loadAchievementContext, evaluateNewlyUnlocked, type UnlockedAchievementResult } from "@/lib/achievementUnlock";
import { BESTIARY_NAME_BY_TYPE } from "@/lib/bestiary";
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
import { jamoInventoryDocId, TIER_ORDER, type JamoTier } from "@/types/jamo";
import type { VocabProgress } from "@/types/vocab";

interface BattleResultRequest {
  outcome: "win" | "lose";
  log: { itemId: string; correct: boolean; critical: boolean }[];
  monsterLevel?: number;
  forced?: boolean;
  jamoDropTier?: JamoTier;
  // 15단계(도전 과제/도감): 네임드 몬스터 처치 기록용 — 이름은 클라이언트가 보낸 값을 신뢰하지
  // 않고 항상 서버가 BESTIARY_NAME_BY_TYPE로 다시 조회한다(monsterType만 신뢰 대상).
  monsterType?: string;
}

function isValidBody(body: unknown): body is BattleResultRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (b.outcome !== "win" && b.outcome !== "lose") return false;
  if (!Array.isArray(b.log)) return false;
  if (b.jamoDropTier !== undefined && !(TIER_ORDER as string[]).includes(b.jamoDropTier as string)) return false;
  return b.log.every(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      typeof (entry as Record<string, unknown>).itemId === "string" &&
      typeof (entry as Record<string, unknown>).correct === "boolean" &&
      typeof (entry as Record<string, unknown>).critical === "boolean"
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

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);

  let result;
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): 활성 캐릭터의 트랙을 해석 — 이후 모든 진행도 읽기/쓰기는
      // trackProgressRef(users/{uid}/trackProgress/{track}) 기준으로 이뤄진다.
      const { characterId, userSnap, trackProgressRef, progress: initialProgress } = await resolveActiveTrackContext(
        tx,
        adminDb,
        uid
      );

      // vocabProgress도 trackProgress 하위로 이전(12.19단계) — 트랙별 SRS 진행도 분리.
      const progressTargets = body.log.map((entry) => ({
        entry,
        ref: trackProgressRef.collection("vocabProgress").doc(entry.itemId),
      }));
      const progressSnaps = await Promise.all(progressTargets.map(({ ref }) => tx.get(ref)));

      // 15단계(도전 과제/도감): 트랜잭션 read/write 순서 제약상 나머지 로직보다 먼저 읽어둔다 —
      // 업적 카탈로그+이미 잠금해제된 목록, 그리고 이 몬스터 종을 처음 잡는 건지 여부.
      const achievementContext = await loadAchievementContext(tx, adminDb, trackProgressRef);
      const defeatedMonsterRef = body.monsterType
        ? trackProgressRef.collection("defeatedMonsters").doc(body.monsterType)
        : null;
      const defeatedMonsterSnap = defeatedMonsterRef ? await tx.get(defeatedMonsterRef) : null;

      let progress: TrackProgressDoc = initialProgress;
      const expBefore = progress.exp;
      const goldBefore = progress.gold;
      let leveledUp = false;
      let jamoDropped: { jamo: string; tier: JamoTier } | null = null;
      let outfitGiftTier: number | null = null;
      let unlockedAchievements: UnlockedAchievementResult[] = [];

      if (body.outcome === "win") {
        const goldBonus = computeSkillBonus(progress.learnedSkills, "goldBonus");
        const reward = computeBattleReward(body.monsterLevel ?? 1);
        const gold = Math.round(reward.gold * (1 + goldBonus));
        progress = { ...progress, gold: progress.gold + gold };
        const levelBefore = progress.level;
        const levelResult = applyExpAndLevel(progress, reward.exp);
        progress = levelResult.user;
        leveledUp = levelResult.leveledUp;
        if (leveledUp) {
          // 레벨업으로 baseStats가 올랐으니 장비 보너스도 다시 얹어서 combatPower를 재계산한다
          const equippedIds = Object.values(progress.equippedItems).filter((id): id is string => !!id);
          const catalogSnaps = await Promise.all(equippedIds.map((id) => tx.get(adminDb.collection("equipment").doc(id))));
          const catalog: Record<string, EquipmentDoc> = {};
          catalogSnaps.forEach((snap, i) => {
            if (snap.exists) catalog[equippedIds[i]] = snap.data() as EquipmentDoc;
          });
          const bonus = computeEquipmentBonus(progress.equippedItems, catalog);
          const effectiveBaseStats = applyEquipmentBonus(progress.baseStats, bonus);
          progress = { ...progress, combatPower: computeCombatPower(effectiveBaseStats, progress.traits) };

          // 11단계: 레벨 5/10을 이 배틀에서 새로 넘겼으면(자모비 선물 이벤트), 활성 캐릭터 문서에
          // pendingOutfitTier를 기록해둔다 — 실제 outfitTier 반영은 다음 마을 진입 시 자모비 대사가
          // 끝난 뒤(claim-outfit-gift API)에만 일어난다. 이미 그 이상 지급/대기 중이면 다시 안 씀
          // (중복 지급 방지).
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

        // 자모 드랍: 몬스터 처치당 1회 굴림, 크리티컬 횟수만큼 확률 보너스(lib/jamo.ts).
        // FieldValue.increment는 사전 읽기 없이 원자적으로 증가하므로 트랜잭션 읽기 순서 제약과 무관하다.
        if (body.jamoDropTier) {
          const critCount = body.log.filter((entry) => entry.critical).length;
          jamoDropped = rollJamoDrop(body.jamoDropTier, critCount);
          if (jamoDropped) {
            const jamoRef = trackProgressRef
              .collection("jamoInventory")
              .doc(jamoInventoryDocId(jamoDropped.tier, jamoDropped.jamo));
            tx.set(jamoRef, { count: FieldValue.increment(1) }, { merge: true });
          }
        }

        // 15단계(도전 과제/도감): 네임드 몬스터 처치 누적 카운트 + "처음 잡은 종"이면 도감 기록.
        // 이름은 클라이언트 값을 신뢰하지 않고 서버가 BESTIARY_NAME_BY_TYPE로 다시 조회한다.
        if (body.monsterType) {
          progress = { ...progress, monstersDefeatedCount: progress.monstersDefeatedCount + 1 };
          if (defeatedMonsterRef && defeatedMonsterSnap && !defeatedMonsterSnap.exists) {
            tx.set(defeatedMonsterRef, {
              name: BESTIARY_NAME_BY_TYPE[body.monsterType] ?? body.monsterType,
              firstDefeatedAt: Date.now(),
            });
          }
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
          tx.set(trackProgressRef.collection("unlockedAchievements").doc(a.id), { unlockedAt: Date.now() });
        });

        // 명예의 전당(전투왕/성장왕) — 승리 시점(레벨업 포함)마다 공개 통계 문서 동기화.
        // nickname/discriminator는 계정 단위(userSnap)에서, 나머지는 방금 갱신한 progress에서.
        const identity = userSnap.data() as { nickname?: string | null; discriminator?: string | null } | undefined;
        tx.set(
          adminDb.collection("leaderboardStats").doc(uid),
          buildLeaderboardStats(
            { nickname: identity?.nickname ?? null, discriminator: identity?.discriminator ?? null },
            progress
          ),
          { merge: true }
        );
      } else {
        // 강제 조우(전투력비 < 0.7) 패배는 exp 비율 감소, 그 외 일반 패배는 기존 고정 페널티
        const penalty = body.forced
          ? computeForcedDefeatPenalty(progress.exp)
          : computeDefeatPenalty(body.monsterLevel ?? 1);
        progress = applyExpPenalty(progress, penalty.exp);
      }

      tx.set(trackProgressRef, progress, { merge: true });

      // 승패와 무관하게 SRS 기록은 항상 남긴다 — 틀린 문제는 오답으로 기록되어야 다음 복습에 반영됨
      progressTargets.forEach(({ entry, ref }, i) => {
        const prev = progressSnaps[i].exists ? (progressSnaps[i].data() as VocabProgress) : undefined;
        const graded = gradeAnswer(prev, entry.correct);
        tx.set(ref, graded, { merge: true });
      });

      return {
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
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({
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
