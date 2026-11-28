import type { SkillEffectType } from "@/types/skill";

// CLAUDE.md "패시브 스킬 (1차 4종)" 표를 코드 상수로 이식.
// 서버(API route)는 클라이언트가 보낸 랭크/효과값을 신뢰하지 않고 이 상수로 검증한다.
export interface SkillDef {
  effectType: SkillEffectType;
  valuePerRank: number;
  maxRank: number;
}

export const SKILL_DEFS: Record<string, SkillDef> = {
  critBoost: { effectType: "critRateBonus", valuePerRank: 0.03, maxRank: 5 },
  guardMercy: { effectType: "guardMercyChance", valuePerRank: 0.04, maxRank: 5 },
  goldFinder: { effectType: "goldBonus", valuePerRank: 0.05, maxRank: 5 },
  comboKeeper: { effectType: "comboKeepCount", valuePerRank: 1, maxRank: 2 },
};

// learnedSkills(skillId → rank)에서 특정 효과 타입의 총 보정치를 합산
export function computeSkillBonus(
  learnedSkills: Record<string, number> | undefined,
  effectType: SkillEffectType
): number {
  if (!learnedSkills) return 0;
  let total = 0;
  for (const [skillId, rank] of Object.entries(learnedSkills)) {
    const def = SKILL_DEFS[skillId];
    if (def && def.effectType === effectType) {
      total += def.valuePerRank * rank;
    }
  }
  return total;
}
