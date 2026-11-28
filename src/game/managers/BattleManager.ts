import { BASE_TIME_LIMIT_MS, computeDamage, resolveAttack, resolveDefense } from "@/lib/combat";
import type { VocabItem } from "@/types/vocab";

export interface BattleParticipantStats {
  hp: number;
  maxHp: number;
  attack: number;
}

// 특성/스킬로부터 계산된 보정치. BattleScene이 traits/learnedSkills를 lib/traits.ts, lib/skills.ts로
// 변환해 넘긴다 — combat.ts의 판정 함수 자체는 건드리지 않고 매개변수로만 반영.
export interface BattleModifiers {
  timeLimitMs: number;
  critRateBonus: number;
  focusStat: number;
  guardMercyChance: number;
  comboKeepAllowance: number; // comboKeeper 랭크 = 콤보 유지 가능한 오답 횟수
}

const DEFAULT_MODIFIERS: BattleModifiers = {
  timeLimitMs: BASE_TIME_LIMIT_MS,
  critRateBonus: 0,
  focusStat: 0,
  guardMercyChance: 0,
  comboKeepAllowance: 0,
};

// /api/battle/result로 그대로 보내는 턴 기록 — 정답 여부는 서버가 choice로 다시 채점하므로
// 클라이언트 판정(correct)은 싣지 않는다.
export interface RoundLogEntry {
  itemId: string;
  choice: string | null; // 시간초과면 null
  critical: boolean; // 방어 턴은 크리티컬 개념이 없어 항상 false — 서버가 자모 드랍 보너스 계산에 사용
}

export interface AttackOutcome {
  correct: boolean;
  critical: boolean;
  damage: number;
  monsterHp: number;
  comboCount: number;
}

export interface DefenseOutcome {
  correct: boolean;
  damage: number;
  playerHp: number;
  comboCount: number;
}

// Phaser에 의존하지 않는 라운드 진행 상태머신. combat.ts의 순수 함수만 사용.
export class BattleManager {
  player: BattleParticipantStats;
  monster: BattleParticipantStats;
  log: RoundLogEntry[] = [];
  comboCount = 0;

  private queue: VocabItem[];
  private cursor = 0;
  private modifiers: BattleModifiers;
  private comboMissesUsed = 0;

  constructor(
    player: BattleParticipantStats,
    monster: BattleParticipantStats,
    queue: VocabItem[],
    modifiers: Partial<BattleModifiers> = {}
  ) {
    this.player = { ...player };
    this.monster = { ...monster };
    this.queue = queue;
    this.modifiers = { ...DEFAULT_MODIFIERS, ...modifiers };
  }

  nextQuestion(): VocabItem {
    const item = this.queue[this.cursor % this.queue.length];
    this.cursor += 1;
    return item;
  }

  submitAttack(item: VocabItem, choice: string | null, elapsedMs: number): AttackOutcome {
    const isCorrect = choice !== null && choice === item.answer;
    const result = resolveAttack(isCorrect, elapsedMs, this.modifiers.timeLimitMs, this.modifiers.critRateBonus);
    const damage = result.hit ? computeDamage(this.player.attack, result.damageMultiplier) : 0;
    this.monster.hp = Math.max(0, this.monster.hp - damage);
    this.log.push({ itemId: item.word, choice, critical: result.critical });
    this.updateCombo(isCorrect);
    return { correct: isCorrect, critical: result.critical, damage, monsterHp: this.monster.hp, comboCount: this.comboCount };
  }

  submitDefense(item: VocabItem, choice: string | null): DefenseOutcome {
    const isCorrect = choice !== null && choice === item.answer;
    const result = resolveDefense(isCorrect, this.modifiers.focusStat, this.modifiers.guardMercyChance);
    const damage = computeDamage(this.monster.attack, result.damageMultiplier);
    this.player.hp = Math.max(0, this.player.hp - damage);
    this.log.push({ itemId: item.word, choice, critical: false });
    this.updateCombo(isCorrect);
    return { correct: isCorrect, damage, playerHp: this.player.hp, comboCount: this.comboCount };
  }

  private updateCombo(correct: boolean) {
    if (correct) {
      this.comboCount += 1;
      return;
    }
    if (this.comboMissesUsed < this.modifiers.comboKeepAllowance) {
      this.comboMissesUsed += 1; // comboKeeper 발동: 콤보 유지, 오답 소진량만 증가
      return;
    }
    this.comboCount = 0;
    this.comboMissesUsed = 0;
  }

  isMonsterDefeated(): boolean {
    return this.monster.hp <= 0;
  }

  isPlayerDefeated(): boolean {
    return this.player.hp <= 0;
  }
}
