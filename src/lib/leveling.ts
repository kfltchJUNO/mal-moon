export const REWARD_EXP_BASE = 15;
export const REWARD_GOLD_BASE = 10;
// 강제 조우가 아닌 일반 패배용 고정 페널티 (1단계부터 사용, 조우 판정이 없던 시절의 기본값).
export const PENALTY_EXP_BASE = 5;
// CLAUDE.md 사냥터 조우 판정: "강제 조우 후 패배 시 exp 감소" — 비율 기반 페널티.
export const FORCED_LOSS_EXP_RATIO = 0.1;
// 레벨업 시 지급하는 특성/스킬 포인트 (수치는 임시, 추후 밸런싱 — CLAUDE.md 지침대로)
export const TRAIT_POINTS_PER_LEVEL = 1;
export const SKILL_POINTS_PER_LEVEL = 1;

export function expToNextLevel(level: number): number {
  return level * 100;
}

// 11단계: 레벨 구간별 복장(자모비 선물 이벤트) — 레벨 5/10 도달 시 지급되는 복장 티어.
// outfitTierForLevel(levelBefore) < outfitTierForLevel(levelAfter)이면 그 배틀에서 새로 해금된 것.
export function outfitTierForLevel(level: number): number {
  if (level >= 10) return 3;
  if (level >= 5) return 2;
  return 1;
}

// 12.19단계(API 전환): UserDoc 전용이던 시그니처를 제네릭으로 바꿔 TrackProgressDoc도 그대로
// 넘길 수 있게 했다 — 두 타입이 여기서 실제로 읽고 쓰는 필드(level/exp/baseStats/traitPoints/
// skillPoints)를 전부 같은 이름으로 갖고 있어(구조적 타이핑), 호출부에서 캐스팅이 필요 없다.
export interface LevelableBaseStats {
  attack: number;
  defense: number;
  maxHp: number;
  maxMp: number;
}

export interface Levelable {
  level: number;
  exp: number;
  baseStats: LevelableBaseStats;
  traitPoints: number;
  skillPoints: number;
}

export interface LevelUpResult<T extends Levelable> {
  user: T;
  leveledUp: boolean;
  levelsGained: number;
}

export function applyExpAndLevel<T extends Levelable>(user: T, expGained: number): LevelUpResult<T> {
  let level = user.level;
  let exp = user.exp + expGained;
  let baseStats = { ...user.baseStats };
  let levelsGained = 0;

  while (exp >= expToNextLevel(level)) {
    exp -= expToNextLevel(level);
    level += 1;
    levelsGained += 1;
    baseStats = {
      attack: baseStats.attack + 2,
      defense: baseStats.defense + 1,
      maxHp: baseStats.maxHp + 10,
      maxMp: baseStats.maxMp + 2,
    };
  }

  return {
    user: {
      ...user,
      level,
      exp,
      baseStats,
      traitPoints: user.traitPoints + levelsGained * TRAIT_POINTS_PER_LEVEL,
      skillPoints: user.skillPoints + levelsGained * SKILL_POINTS_PER_LEVEL,
    },
    leveledUp: levelsGained > 0,
    levelsGained,
  };
}

export function computeBattleReward(monsterLevel: number = 1): { gold: number; exp: number } {
  return {
    gold: REWARD_GOLD_BASE + monsterLevel * 2,
    exp: REWARD_EXP_BASE,
  };
}

export function computeDefeatPenalty(monsterLevel: number = 1): { exp: number } {
  return { exp: PENALTY_EXP_BASE + monsterLevel };
}

// 강제 조우(전투력비 < 0.7) 패배 전용 — 현재 exp의 일정 비율만큼 감소
export function computeForcedDefeatPenalty(currentExp: number): { exp: number } {
  return { exp: Math.round(currentExp * FORCED_LOSS_EXP_RATIO) };
}

// exp는 0 밑으로 내려가지 않는다. 레벨 자체는 낮추지 않음(패배로 인한 강등 없음).
export function applyExpPenalty<T extends { exp: number }>(user: T, penaltyExp: number): T {
  return { ...user, exp: Math.max(0, user.exp - penaltyExp) };
}
