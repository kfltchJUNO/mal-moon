// 23단계(일일 퀘스트): 클라이언트(퀘스트 패널)와 서버(진행도 집계/보상 지급)가 같은 정의를 쓴다.
// 진행도는 활성 트랙 기준 users/{uid}/trackProgress/{track}/dailyQuests/{KST 날짜}에 쌓이고,
// 날짜가 바뀌면 새 문서가 되므로 별도 초기화 작업 없이 자정(KST)에 자연히 리셋된다.
export type DailyQuestId = "correctAnswers" | "monstersDefeated" | "wordsCompleted";

export interface DailyQuestDef {
  id: DailyQuestId;
  title: string;
  target: number;
  rewardGold: number;
}

// 정답은 네임드 전투(서버 재채점된 턴)+일필휘지전, 처치는 네임드+커먼몹(미니몹 제외 — 업적과 동일 기준),
// 단어는 자모 단어 조합 완성. 보상 골드는 방물장수 꾸미기 상점에서 쓴다.
export const DAILY_QUESTS: DailyQuestDef[] = [
  { id: "correctAnswers", title: "문제 10개 맞히기", target: 10, rewardGold: 50 },
  { id: "monstersDefeated", title: "몬스터 5마리 처치", target: 5, rewardGold: 50 },
  { id: "wordsCompleted", title: "단어 1개 완성하기", target: 1, rewardGold: 80 },
];

export interface DailyQuestDoc {
  correctAnswers?: number;
  monstersDefeated?: number;
  wordsCompleted?: number;
  claimed?: Partial<Record<DailyQuestId, boolean>>;
}

export interface DailyQuestStatus extends DailyQuestDef {
  progress: number;
  claimed: boolean;
}

export function buildDailyQuestStatus(doc: DailyQuestDoc | undefined): DailyQuestStatus[] {
  return DAILY_QUESTS.map((quest) => ({
    ...quest,
    progress: Math.min(quest.target, doc?.[quest.id] ?? 0),
    claimed: doc?.claimed?.[quest.id] === true,
  }));
}
