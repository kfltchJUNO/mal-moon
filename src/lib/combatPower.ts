// 전투력 계산 공식. CLAUDE.md에 구체적 수치가 정의돼 있지 않아 새로 정한 placeholder —
// 장비 시스템이 붙는 3단계 이후 밸런싱 대상. baseStats/traits 변경(레벨업, 특성 분배) 시점에만
// 호출해 users/{uid}.combatPower에 캐싱하고, 전투/조우 판정에서는 캐싱된 값만 사용한다.
//
// UserDoc을 직접 import하지 않고 구조적 타입을 받는다 — types/user.ts의 createDefaultUserDoc()이
// 이 함수를 호출하므로, 반대 방향으로 import하면 순환 참조가 생긴다.
interface BaseStatsInput {
  attack: number;
  defense: number;
  maxHp: number;
  maxMp: number;
}

interface TraitsInput {
  luck: number;
  speed: number;
  focus: number;
  vitality: number;
}

export function computeCombatPower(baseStats: BaseStatsInput, traits: TraitsInput): number {
  return Math.round(
    baseStats.attack * 2 +
      baseStats.defense * 1.5 +
      baseStats.maxHp * 0.4 +
      baseStats.maxMp * 0.2 +
      traits.vitality * 3 +
      traits.focus * 2 +
      traits.luck * 1.5 +
      traits.speed * 1.5
  );
}
