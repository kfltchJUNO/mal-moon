// 콤보 유효성 검증 공통 유틸 — /api/quickBattle/answer와 /api/miniMonster/kill이 공유한다.
// 클라이언트가 보낸 comboCount는 신뢰하지 않고, 서버가 Firestore에 저장해둔 이전 콤보/시각
// (users/{uid}/comboState/{context})을 기준으로 서버가 직접 다음 콤보값을 계산한다.
export function nextComboCount(
  storedCombo: number,
  lastEventAt: number,
  now: number,
  windowMs: number,
  success: boolean
): number {
  if (!success) return 0;
  if (now - lastEventAt <= windowMs) return storedCombo + 1;
  return 1; // 윈도우를 벗어났으면 새 콤보의 시작(1)
}

export interface MiniMonsterDropResult {
  dropAmount: number;
  isJackpot: boolean;
}

const JACKPOT_CHANCE = 0.03;
const JACKPOT_MULTIPLIER_MIN = 5;
const JACKPOT_MULTIPLIER_MAX = 10;
const COMBO_BONUS_DIVISOR = 5; // 콤보 5마다 여분 먹물방울 +1

// 처치당 먹물방울 1~3개 랜덤 + 콤보 비례 보너스, 약 3% 확률로 5~10배 "대박 알갱이"
export function rollMiniMonsterDrop(comboCount: number, rng: () => number = Math.random): MiniMonsterDropResult {
  const base = 1 + Math.floor(rng() * 3); // 1~3
  const comboBonus = Math.floor(comboCount / COMBO_BONUS_DIVISOR);
  const isJackpot = rng() < JACKPOT_CHANCE;
  const jackpotMultiplier = isJackpot
    ? JACKPOT_MULTIPLIER_MIN + Math.floor(rng() * (JACKPOT_MULTIPLIER_MAX - JACKPOT_MULTIPLIER_MIN + 1))
    : 1;
  return { dropAmount: (base + comboBonus) * jackpotMultiplier, isJackpot };
}
