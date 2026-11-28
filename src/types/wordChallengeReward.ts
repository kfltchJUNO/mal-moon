// 16단계(누적형 장비 보상): 개별 단어의 뜻과 매칭되는 장비를 주는 대신, 같은 티어 단어를
// N개 완성할 때마다 그 티어에 맞는 등급의 장비 1개를 지급하는 방식 — CLAUDE.md 결정사항 참고.
import type { EquipmentRarity } from "./equipment";
import type { JamoTier } from "./jamo";

// Firestore `users/{uid}/trackProgress/{track}/tierCompletionCounts/{tier}` — 12.19단계 이후
// 진행도가 전부 트랙별로 분리돼 있어(unlockedAchievements/defeatedMonsters와 동일 패턴)
// 이 카운터도 트랙별로 둔다. rewardsClaimed는 이미 지급받은 보상 횟수 — 중복 지급 방지용.
export interface TierCompletionCountDoc {
  completedCount: number;
  rewardsClaimed: number;
}

export function createDefaultTierCompletionCountDoc(): TierCompletionCountDoc {
  return { completedCount: 0, rewardsClaimed: 0 };
}

// Firestore `wordChallengeRewardRules/{tier}` — 공개 읽기, 쓰기는 Admin SDK(시딩 스크립트)만
// (기존 achievements/equipment 등 카탈로그 컬렉션과 동일 원칙).
export interface WordChallengeRewardRuleDoc {
  wordsRequired: number;
  equipmentRarity: EquipmentRarity;
}

export interface TierProgressSummary {
  tier: JamoTier;
  completedInCycle: number;
  wordsRequired: number;
}
