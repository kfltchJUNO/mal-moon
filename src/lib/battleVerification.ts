// 네임드 전투(BattleScene) 결과를 서버가 직접 재현해 승패를 판정한다 — 클라이언트가 보낸
// "win"을 그대로 믿지 않기 위한 순수 함수. BattleScene/BattleManager와 같은 규칙:
// 0번째 턴은 공격, 이후 공격/방어가 번갈아 나오며, 몬스터나 플레이어 HP가 0이 되는 순간 전투가 끝난다.
//
// 확률 요소 두 가지는 재현할 수 없어 다르게 다룬다:
// - 크리티컬(시간 기반 또는 luck 확률): 클라이언트 주장을 받되, "정답인 공격 턴"에서만 인정.
// - guardMercy(방어 실패 시 확률로 데미지 절반): 플레이어에게 가장 유리한 경우(항상 발동)로 계산.
//   정직한 클라이언트의 실제 HP는 항상 이 최선값 이하이므로, 정상 승리를 잘못 거부하는 일이 없다.
import { CRIT_DAMAGE_MULTIPLIER, computeDamage, defenseDamageMultiplier } from "./combat";

export interface VerifiedTurn {
  correct: boolean;
  critical: boolean;
}

export interface NamedBattleParams {
  playerAttack: number;
  playerMaxHp: number;
  monsterMaxHp: number;
  monsterAttack: number;
  focusStat: number;
  guardMercyChance: number;
}

export type NamedBattleSimulation =
  | { valid: false; reason: string }
  | { valid: true; outcome: "win" | "lose"; criticalCount: number };

export function simulateNamedBattle(turns: VerifiedTurn[], params: NamedBattleParams): NamedBattleSimulation {
  let monsterHp = params.monsterMaxHp;
  let bestCasePlayerHp = params.playerMaxHp;
  let criticalCount = 0;
  const mercyPossible = params.guardMercyChance > 0;

  for (let i = 0; i < turns.length; i++) {
    if (monsterHp <= 0) return { valid: false, reason: "몬스터 처치 이후에도 턴이 이어졌습니다." };
    if (bestCasePlayerHp <= 0) return { valid: false, reason: "플레이어 패배 이후에도 턴이 이어졌습니다." };

    const turn = turns[i];
    if (i % 2 === 0) {
      if (!turn.correct) continue;
      const critical = turn.critical;
      if (critical) criticalCount += 1;
      monsterHp -= computeDamage(params.playerAttack, critical ? CRIT_DAMAGE_MULTIPLIER : 1);
    } else {
      const multiplier = defenseDamageMultiplier(turn.correct, params.focusStat, mercyPossible);
      bestCasePlayerHp -= computeDamage(params.monsterAttack, multiplier);
    }
  }

  return { valid: true, outcome: monsterHp <= 0 ? "win" : "lose", criticalCount };
}
