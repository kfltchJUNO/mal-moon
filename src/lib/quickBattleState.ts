// 일필휘지전(커먼몹) 서버 상태 — users/{uid}/comboState/quickBattle 문서 하나에 콤보와 함께
// "지금 누구와 싸우는 중이고 얼마나 데미지를 줬는지"를 기록한다. 몬스터 HP는 클라이언트
// 화면에서만 관리되지만, 처치 기록(/api/monster/record-defeat)은 이 누적 데미지가 실제로
// 몬스터 최대 HP에 도달했을 때만 인정한다.
export interface QuickBattleStateDoc {
  comboCount: number;
  lastEventAt: number;
  targetSpawnKey?: string;
  damageDealt?: number;
}

// 클라이언트는 답변 후 다음 문제까지 NEXT_ROUND_DELAY_MS(700ms)를 기다린다 — 그보다 훨씬 짧은
// 간격의 연속 요청은 사람이 아니라 스크립트다.
export const MIN_QUICK_ANSWER_INTERVAL_MS = 300;

// 지금 상대가 바뀌었으면 누적 데미지를 0부터 다시 센다.
export function damageDealtAgainst(state: QuickBattleStateDoc, key: string): number {
  return state.targetSpawnKey === key ? state.damageDealt ?? 0 : 0;
}
