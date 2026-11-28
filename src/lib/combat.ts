// 전투 판정 순수 함수 — 클라이언트(BattleManager)와 서버(API route) 양쪽에서 import
// CLAUDE.md "전투 판정 기준" / "특성 → 스탯 반영 공식" / "사냥터 조우 판정" 그대로 구현.

export const BASE_TIME_LIMIT_MS = 10000;
const CRIT_TIME_RATIO = 0.5;
export const CRIT_DAMAGE_MULTIPLIER = 1.5;
const BASE_DEFENSE_REDUCTION = 0.8;
const MAX_DEFENSE_REDUCTION = 0.95;
const GUARD_MERCY_MULTIPLIER = 0.5;

export interface AttackResult {
  hit: boolean;
  critical: boolean;
  damageMultiplier: number;
}

// 공격 성공 = 정답. 크리티컬은 두 경로 중 하나만 만족해도 발동:
// (1) 제한시간 50% 이내 정답 (기존 1단계 판정, 그대로 유지)
// (2) luck 특성/critBoost 스킬로 얻은 확률(critRateBonus)에 당첨
export function resolveAttack(
  isCorrect: boolean,
  elapsedMs: number,
  timeLimitMs: number = BASE_TIME_LIMIT_MS,
  critRateBonus: number = 0,
  rng: () => number = Math.random
): AttackResult {
  if (!isCorrect) {
    return { hit: false, critical: false, damageMultiplier: 0 };
  }
  const timeCritical = elapsedMs <= timeLimitMs * CRIT_TIME_RATIO;
  const luckyCritical = critRateBonus > 0 && rng() < critRateBonus;
  const critical = timeCritical || luckyCritical;
  return { hit: true, critical, damageMultiplier: critical ? CRIT_DAMAGE_MULTIPLIER : 1 };
}

export interface DefenseResult {
  blocked: boolean;
  damageMultiplier: number;
}

// 방어 성공 = 정답 (데미지 (80% + focus보정) 감소)
// 방어 실패 = 오답/시간초과 (데미지 100%, guardMercy 발동 시 50% 무효)
export function resolveDefense(
  isCorrect: boolean,
  focusStat: number = 0,
  guardMercyChance: number = 0
): DefenseResult {
  const mercyTriggered = !isCorrect && Math.random() < guardMercyChance;
  return { blocked: isCorrect, damageMultiplier: defenseDamageMultiplier(isCorrect, focusStat, mercyTriggered) };
}

// 확률(guardMercy) 굴림만 뺀 결정적 버전 — 서버의 전투 재현 검증(battleVerification.ts)이
// "자비가 발동했다고 가정한 최선의 경우"를 계산할 때 클라이언트와 정확히 같은 수식을 쓰도록 공유한다.
export function defenseDamageMultiplier(isCorrect: boolean, focusStat: number, mercyTriggered: boolean): number {
  if (isCorrect) {
    const reduction = Math.min(MAX_DEFENSE_REDUCTION, BASE_DEFENSE_REDUCTION + focusStat * 0.01);
    return 1 - reduction;
  }
  return mercyTriggered ? GUARD_MERCY_MULTIPLIER : 1;
}

export function computeDamage(baseDamage: number, multiplier: number): number {
  return Math.max(0, Math.round(baseDamage * multiplier));
}

export interface EncounterResult {
  battle: boolean;
  forced: boolean;
}

// 사냥터 조우 판정 (클라이언트에서 계산, 서버 검증 불필요 — 전투 결과 반영만 서버 검증)
// 전투력비 >= 1.5   → 조우 없음 (통과)
// 0.7 ~ 1.5         → 확률 조우 (비율이 낮을수록 40%→60%로 선형 증가)
// 전투력비 < 0.7    → 강제 조우
export function resolveEncounter(combatPowerRatio: number, rng: () => number = Math.random): EncounterResult {
  if (combatPowerRatio >= 1.5) return { battle: false, forced: false };
  if (combatPowerRatio < 0.7) return { battle: true, forced: true };

  const t = (combatPowerRatio - 0.7) / (1.5 - 0.7); // 0(약함)~1(강함)
  const encounterChance = 0.6 - t * 0.2; // ratio=0.7→60%, ratio=1.5→40%
  return { battle: rng() < encounterChance, forced: false };
}
