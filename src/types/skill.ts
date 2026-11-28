export type SkillEffectType = "critRateBonus" | "guardMercyChance" | "goldBonus" | "comboKeepCount";

// Firestore `skills/{skillId}` 문서 — 클라이언트 표시(이름/설명)용. 랭크 유효성 검증은
// 서버가 lib/skills.ts의 SKILL_DEFS(코드 상수)로 하며 이 문서 값을 신뢰하지 않는다.
export interface SkillDoc {
  name: string;
  description: string;
  effectType: SkillEffectType;
  valuePerRank: number;
  maxRank: number;
}
