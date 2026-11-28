import type { Firestore, Transaction, DocumentReference } from "firebase-admin/firestore";
import type { AchievementCondition, AchievementDoc } from "@/types/achievement";

// 15단계(도전 과제) — 각 게임플레이 API가 트랜잭션 안에서 공유하는 판정 로직.
// Firestore 트랜잭션은 모든 읽기가 모든 쓰기보다 먼저 끝나야 하므로, "읽기"(loadAchievementContext)와
// "판정+쓰기 대상 계산"(evaluateNewlyUnlocked, 순수 함수)을 분리했다 — 호출부는 트랜잭션 시작
// 직후(다른 읽기들과 함께) loadAchievementContext를 부르고, progress가 최종 확정된 뒤에
// evaluateNewlyUnlocked로 판정한 결과를 tx.set()으로 직접 기록한다.
export interface AchievementContext {
  catalog: Record<string, AchievementDoc>;
  alreadyUnlockedIds: Set<string>;
}

export async function loadAchievementContext(
  tx: Transaction,
  adminDb: Firestore,
  trackProgressRef: DocumentReference
): Promise<AchievementContext> {
  const [catalogSnap, unlockedSnap] = await Promise.all([
    tx.get(adminDb.collection("achievements")),
    tx.get(trackProgressRef.collection("unlockedAchievements")),
  ]);
  const catalog: Record<string, AchievementDoc> = {};
  catalogSnap.docs.forEach((doc) => {
    catalog[doc.id] = doc.data() as AchievementDoc;
  });
  return { catalog, alreadyUnlockedIds: new Set(unlockedSnap.docs.map((doc) => doc.id)) };
}

// 판정에 필요한 최소 진행도 값 — 호출부가 최종 progress에서 뽑아서 넘긴다.
export interface AchievementProgressSnapshot {
  level: number;
  wordsCreatedCount: number;
  monstersDefeatedCount: number;
}

// won: 이번 API 호출이 전투/퀵배틀 승리였는지(firstWin 조건 판정용) — 이미 달성한 업적은
// alreadyUnlockedIds가 걸러주므로, "이 이벤트가 승리다"라는 사실 하나만 있으면
// firstWin은 자연히 "처음 승리했을 때 한 번만" 발동한다(별도 승수 카운터 불필요).
export interface AchievementEventContext {
  won?: boolean;
}

function conditionMet(
  condition: AchievementCondition,
  progress: AchievementProgressSnapshot,
  context: AchievementEventContext
): boolean {
  switch (condition.type) {
    case "firstWin":
      return !!context.won;
    case "levelReached":
      return progress.level >= condition.threshold;
    case "wordsCompleted":
      return progress.wordsCreatedCount >= condition.threshold;
    case "monstersDefeated":
      return progress.monstersDefeatedCount >= condition.threshold;
    default:
      return false;
  }
}

export interface UnlockedAchievementResult {
  id: string;
  title: string;
}

// 순수 함수(Firestore 호출 없음) — achievementContext.catalog를 순회해 아직 안 뚫린 업적 중
// 이번 이벤트로 조건이 충족된 것만 골라낸다. 호출부는 반환된 각 id에 대해
// tx.set(trackProgressRef.collection("unlockedAchievements").doc(id), {unlockedAt: Date.now()})를
// 직접 호출해야 한다(이 함수는 판정만 하고 쓰기는 하지 않음 — 트랜잭션 read/write 순서 제약 때문).
export function evaluateNewlyUnlocked(
  context: AchievementContext,
  progress: AchievementProgressSnapshot,
  eventContext: AchievementEventContext
): UnlockedAchievementResult[] {
  const results: UnlockedAchievementResult[] = [];
  for (const [id, achievement] of Object.entries(context.catalog)) {
    if (context.alreadyUnlockedIds.has(id)) continue;
    if (conditionMet(achievement.condition, progress, eventContext)) {
      results.push({ id, title: achievement.title });
    }
  }
  return results;
}
