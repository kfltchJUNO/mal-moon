// 일필휘지전(커먼몹 속사 인식 전투) 판정 로직 — 순수 함수, API route(서버)에서만 데미지를 계산한다.
// 클라이언트는 이 파일의 시간제한 상수만 참조해 자체 타이머를 돌리고, 실제 데미지 숫자는 신뢰하지 않는다.
export const QUICK_BATTLE_TIME_LIMIT_MS = 3000;

const QUICK_BATTLE_BASE_DAMAGE = 15;

// 반응 속도 기반 데미지 — 즉시 정답이면 최대 2배(BASE*2), 제한시간을 꽉 채워 답하면 1배에 수렴.
export function computeQuickBattleDamage(
  responseTimeMs: number,
  timeLimitMs: number = QUICK_BATTLE_TIME_LIMIT_MS
): number {
  const ratio = Math.max(0, Math.min(1, responseTimeMs / timeLimitMs));
  const multiplier = 2 - ratio;
  return Math.round(QUICK_BATTLE_BASE_DAMAGE * multiplier);
}
