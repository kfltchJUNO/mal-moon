// CLAUDE.md "특성(traits) → 스탯 반영 공식" 순수 함수 구현.
// focus → 방어 경감률은 combat.ts의 resolveDefense(isCorrect, focusStat, ...)가 이미
// "80% + focus*1%p" 공식을 구현하고 있어 여기서 따로 만들지 않고 focus 값을 그대로 넘긴다.
import { BASE_TIME_LIMIT_MS } from "./combat";
import type { JamoTier } from "@/types/jamo";

// 4단계: 전투 템포 개선 — 초급 사냥터만 우선 단축, 나머지 티어는 기존 BASE_TIME_LIMIT_MS(10초) 유지.
const TIER_BASE_TIME_LIMIT_MS: Partial<Record<JamoTier, number>> = {
  beginner: 7000,
};

// speed → 제한시간 = tier별 기본시간 + (speed × 0.5초)
export function effectiveTimeLimitMs(speed: number, tier?: JamoTier): number {
  const base = (tier && TIER_BASE_TIME_LIMIT_MS[tier]) ?? BASE_TIME_LIMIT_MS;
  return base + speed * 500;
}

// luck → 크리티컬 확률 = baseCritRate(0) + (luck × 0.5%p) + 스킬보너스
// 기존 "제한시간 50% 이내 정답 = 크리티컬"(시간 기반) 판정과는 별개의 확률 경로로 combat.ts에 더해진다.
export function effectiveCritRateBonus(luck: number, skillCritBonus: number = 0): number {
  return luck * 0.005 + skillCritBonus;
}

// vitality → maxHp = baseMaxHp × (1 + vitality × 0.02)
export function effectiveMaxHp(baseMaxHp: number, vitality: number): number {
  return Math.round(baseMaxHp * (1 + vitality * 0.02));
}
