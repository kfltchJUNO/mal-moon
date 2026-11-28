import { NextRequest, NextResponse } from "next/server";
import type { QuerySnapshot } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { computeCombatPower } from "@/lib/combatPower";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { applyExpAndLevel } from "@/lib/leveling";
import { inheritedTierCandidates, requiredJamoCounts } from "@/lib/jamo";
import { buildLeaderboardStats } from "@/lib/leaderboard";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { addDailyQuestProgress } from "@/lib/dailyQuestServer";
import { loadAchievementContext, evaluateNewlyUnlocked, type UnlockedAchievementResult } from "@/lib/achievementUnlock";
import type { EquipmentDoc, EquipmentRarity, EquipmentSlot } from "@/types/equipment";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { TierCompletionCountDoc, TierProgressSummary, WordChallengeRewardRuleDoc } from "@/types/wordChallengeReward";
import { jamoInventoryDocId, type JamoInventoryDoc, type WordChallengeDoc } from "@/types/jamo";

interface CompleteChallengeRequest {
  challengeId: string;
}

function isValidBody(body: unknown): body is CompleteChallengeRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.challengeId === "string" && b.challengeId.length > 0;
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
  const { challengeId } = body;

  const adminDb = getAdminDb();
  const challengeRef = adminDb.collection("wordChallenges").doc(challengeId);

  let result: {
    level: number;
    exp: number;
    gold: number;
    leveledUp: boolean;
    combatPower: number;
    definition: string;
    exampleSentence: string;
    pronunciationAudioUrl: string | null;
    unlockedAchievements: UnlockedAchievementResult[];
    tierProgress: TierProgressSummary | null;
    equipmentReward: { itemId: string; name: string; rarity: EquipmentRarity; slot: EquipmentSlot } | null;
  };
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): 활성 캐릭터의 트랙을 먼저 해석 — 이어지는 자모 인벤토리 읽기가
      // trackProgressRef를 필요로 하므로 순서대로 처리한다.
      const { userSnap, trackProgressRef, progress: initialProgress } = await resolveActiveTrackContext(
        tx,
        adminDb,
        uid
      );
      // 15단계(도전 과제): 나머지 로직보다 먼저 읽어둔다(트랜잭션 read-before-write 제약).
      const achievementContext = await loadAchievementContext(tx, adminDb, trackProgressRef);
      const challengeSnap = await tx.get(challengeRef);
      if (!challengeSnap.exists) {
        throw new Error("CHALLENGE_NOT_FOUND");
      }
      const challenge = challengeSnap.data() as WordChallengeDoc;
      const progress: TrackProgressDoc = initialProgress;

      if (progress.completedWordChallengeIds.includes(challengeId)) {
        throw new Error("ALREADY_COMPLETED");
      }

      // 클라이언트가 보낸 자모 시퀀스는 신뢰하지 않는다 — targetWord를 서버가 직접 다시 분해해서
      // 필요한 자모 개수를 집계하고, 보유량과 대조한다(서버 최종 검증 원칙).
      // 16단계(자모 티어 상속): 챌린지 티어 T를 요구하면 T 이상(T, T+1, ..., topTier)의 같은
      // 자모 재고로 충족 가능 — T보다 낮은 티어는 불가. inheritedTierCandidates(challenge.tier)가
      // 이미 [T, T+1, ...] 오름차순을 반환하므로, 이 순서 그대로 소모하면 "정확히 T부터 소모,
      // 모자라면 한 단계씩 위 티어 확인"이 자동으로 만족된다(lib/jamo.ts 주석 참고).
      const counts = requiredJamoCounts(challenge.targetWord);
      const needs = Array.from(counts.entries()).map(([jamo, count]) => {
        const candidateTiers = inheritedTierCandidates(challenge.tier);
        const candidates = candidateTiers.map((tier) => ({
          tier,
          ref: trackProgressRef.collection("jamoInventory").doc(jamoInventoryDocId(tier, jamo)),
        }));
        return { jamo, count, candidates };
      });

      const allRefs = needs.flatMap((n) => n.candidates.map((c) => c.ref));
      const allSnaps = await Promise.all(allRefs.map((ref) => tx.get(ref)));
      let snapCursor = 0;
      const needsWithOwned = needs.map((n) => {
        const ownedPerCandidate = n.candidates.map(() => {
          const snap = allSnaps[snapCursor++];
          return snap.exists ? (snap.data() as JamoInventoryDoc).count : 0;
        });
        const totalOwned = ownedPerCandidate.reduce((a, b) => a + b, 0);
        return { ...n, ownedPerCandidate, totalOwned };
      });

      const hasEnough = needsWithOwned.every((n) => n.totalOwned >= n.count);
      if (!hasEnough) {
        throw new Error("INSUFFICIENT_JAMO");
      }

      // 16단계(누적형 장비 보상): 이 챌린지 티어의 완성 누적 카운터 + 보상 규칙을 읽어둔다
      // (다른 모든 쓰기보다 먼저 — read-before-write). 규칙 문서가 없으면(시딩 전 등 방어적
      // 상황) 보상 없이 카운터만 증가시킨다.
      const tierCompletionRef = trackProgressRef.collection("tierCompletionCounts").doc(challenge.tier);
      const rewardRuleRef = adminDb.collection("wordChallengeRewardRules").doc(challenge.tier);
      const [tierCompletionSnap, rewardRuleSnap] = await Promise.all([
        tx.get(tierCompletionRef),
        tx.get(rewardRuleRef),
      ]);
      const tierCompletion: TierCompletionCountDoc = tierCompletionSnap.exists
        ? (tierCompletionSnap.data() as TierCompletionCountDoc)
        : { completedCount: 0, rewardsClaimed: 0 };
      const rewardRule = rewardRuleSnap.exists ? (rewardRuleSnap.data() as WordChallengeRewardRuleDoc) : null;

      const newTierCompletedCount = tierCompletion.completedCount + 1;
      let rewardsClaimedAfter = tierCompletion.rewardsClaimed;
      let equipmentCandidatesSnap: QuerySnapshot | null = null;
      if (rewardRule) {
        const unclaimedProgress = newTierCompletedCount - rewardsClaimedAfter * rewardRule.wordsRequired;
        if (unclaimedProgress >= rewardRule.wordsRequired) {
          // 보상 대상 등급의 카탈로그를 후보로 미리 읽어둔다(역시 쓰기 전) — 실제 지급/랜덤
          // 선택은 아래 쓰기 구간에서 처리.
          equipmentCandidatesSnap = await tx.get(
            adminDb.collection("equipment").where("rarity", "==", rewardRule.equipmentRarity)
          );
        }
      }

      const levelResult = applyExpAndLevel(progress, challenge.reward.exp);
      let updatedProgress: TrackProgressDoc = {
        ...levelResult.user,
        gold: levelResult.user.gold + challenge.reward.gold,
        completedWordChallengeIds: [...progress.completedWordChallengeIds, challengeId],
        wordsCreatedCount: progress.wordsCreatedCount + 1,
      };

      if (levelResult.leveledUp) {
        // battle/result와 동일 패턴: 레벨업으로 baseStats가 올랐으니 장비 보너스 다시 얹어 재계산
        const equippedIds = Object.values(updatedProgress.equippedItems).filter((id): id is string => !!id);
        const catalogSnaps = await Promise.all(equippedIds.map((id) => tx.get(adminDb.collection("equipment").doc(id))));
        const catalog: Record<string, EquipmentDoc> = {};
        catalogSnaps.forEach((snap, i) => {
          if (snap.exists) catalog[equippedIds[i]] = snap.data() as EquipmentDoc;
        });
        const bonus = computeEquipmentBonus(updatedProgress.equippedItems, catalog);
        const effectiveBaseStats = applyEquipmentBonus(updatedProgress.baseStats, bonus);
        updatedProgress = { ...updatedProgress, combatPower: computeCombatPower(effectiveBaseStats, updatedProgress.traits) };
      }

      // 15단계(도전 과제): wordsCompleted/levelReached 조건 판정 — 이 호출은 전투 승리가 아니라
      // "won" 컨텍스트를 안 준다(firstWin은 전투 API 전용).
      const unlockedAchievements = evaluateNewlyUnlocked(
        achievementContext,
        {
          level: updatedProgress.level,
          wordsCreatedCount: updatedProgress.wordsCreatedCount,
          monstersDefeatedCount: updatedProgress.monstersDefeatedCount,
        },
        {}
      );
      unlockedAchievements.forEach((a) => {
        tx.set(trackProgressRef.collection("unlockedAchievements").doc(a.id), { unlockedAt: Date.now() });
      });

      needsWithOwned.forEach((n) => {
        let remaining = n.count;
        n.candidates.forEach((c, i) => {
          if (remaining <= 0) return;
          const take = Math.min(remaining, n.ownedPerCandidate[i]);
          if (take <= 0) return;
          tx.set(c.ref, { count: n.ownedPerCandidate[i] - take }, { merge: true });
          remaining -= take;
        });
      });
      tx.set(trackProgressRef, updatedProgress, { merge: true });
      addDailyQuestProgress(tx, trackProgressRef, { wordsCompleted: 1 });

      // 16단계(누적형 장비 보상): 후보 등급 카탈로그를 미리 읽어뒀다면(위에서 임계값을 넘긴
      // 경우) 그중 하나를 무작위로 지급하고 rewardsClaimed를 올린다. 후보가 비어 있으면(카탈로그
      // 시딩 누락 등 방어적 상황) 지급하지 않고 그대로 둔다 — 다음 완료 시 다시 시도된다.
      let equipmentReward: { itemId: string; name: string; rarity: EquipmentRarity; slot: EquipmentSlot } | null = null;
      if (equipmentCandidatesSnap && equipmentCandidatesSnap.size > 0) {
        const docs = equipmentCandidatesSnap.docs;
        const picked = docs[Math.floor(Math.random() * docs.length)];
        const itemData = picked.data() as EquipmentDoc;
        tx.set(
          trackProgressRef.collection("inventory").doc(picked.id),
          { acquiredAt: new Date().toISOString(), equipped: false, slot: itemData.slot },
          { merge: true }
        );
        equipmentReward = { itemId: picked.id, name: itemData.name, rarity: itemData.rarity, slot: itemData.slot };
        rewardsClaimedAfter += 1;
      }
      tx.set(
        tierCompletionRef,
        { completedCount: newTierCompletedCount, rewardsClaimed: rewardsClaimedAfter },
        { merge: true }
      );

      // 명예의 전당(단어왕) — 챌린지 완료마다 공개 통계 문서 동기화
      const identity = userSnap.data() as { nickname?: string | null; discriminator?: string | null } | undefined;
      tx.set(
        adminDb.collection("leaderboardStats").doc(uid),
        buildLeaderboardStats(
          { nickname: identity?.nickname ?? null, discriminator: identity?.discriminator ?? null },
          updatedProgress
        ),
        { merge: true }
      );

      return {
        level: updatedProgress.level,
        exp: updatedProgress.exp,
        gold: updatedProgress.gold,
        leveledUp: levelResult.leveledUp,
        combatPower: updatedProgress.combatPower,
        definition: challenge.definition,
        exampleSentence: challenge.exampleSentence,
        pronunciationAudioUrl: challenge.pronunciationAudioUrl ?? null,
        unlockedAchievements,
        tierProgress: rewardRule
          ? {
              tier: challenge.tier,
              completedInCycle: newTierCompletedCount - rewardsClaimedAfter * rewardRule.wordsRequired,
              wordsRequired: rewardRule.wordsRequired,
            }
          : null,
        equipmentReward,
      };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "CHALLENGE_NOT_FOUND") {
      return NextResponse.json({ error: "존재하지 않는 챌린지입니다." }, { status: 404 });
    }
    if (err instanceof Error && err.message === "ALREADY_COMPLETED") {
      return NextResponse.json({ error: "이미 완료한 챌린지입니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "INSUFFICIENT_JAMO") {
      return NextResponse.json({ error: "필요한 자모가 부족합니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
