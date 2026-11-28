import type { VocabItem, VocabProgress } from "@/types/vocab";

const MIN_EASE_FACTOR = 1.3;
const DAY_MS = 24 * 60 * 60 * 1000;
const INITIAL_EASE_FACTOR = 2.5;

export function createInitialProgress(): VocabProgress {
  return {
    correctCount: 0,
    wrongCount: 0,
    easeFactor: INITIAL_EASE_FACTOR,
    repetitions: 0,
    intervalDays: 0,
    lastReviewedAt: new Date(0).toISOString(),
    nextReviewDate: new Date(0).toISOString(),
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

// SM-2 간소화 버전: 정답=quality 4, 오답=quality 2로 고정
export function gradeAnswer(
  prev: VocabProgress | undefined,
  correct: boolean,
  now: Date = new Date()
): VocabProgress {
  const base = prev ?? createInitialProgress();
  const quality = correct ? 4 : 2;

  const easeFactor = Math.max(
    MIN_EASE_FACTOR,
    base.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
  );

  let repetitions: number;
  let intervalDays: number;

  if (!correct) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    repetitions = base.repetitions + 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 6;
    else intervalDays = Math.round(base.intervalDays * easeFactor);
  }

  return {
    correctCount: base.correctCount + (correct ? 1 : 0),
    wrongCount: base.wrongCount + (correct ? 0 : 1),
    easeFactor,
    repetitions,
    intervalDays,
    lastReviewedAt: now.toISOString(),
    nextReviewDate: addDays(now, intervalDays).toISOString(),
  };
}

// 이미 한 번 이상 풀었고 복습 시점(nextReviewDate)이 지난 항목 수 — 훈장님 대사(22단계)에 사용.
export function countDueItems(
  items: VocabItem[],
  progressMap: Record<string, VocabProgress>,
  now: Date = new Date()
): number {
  return items.filter((item) => {
    const progress = progressMap[item.word];
    return progress !== undefined && new Date(progress.nextReviewDate).getTime() <= now.getTime();
  }).length;
}

// nextReviewDate가 지난 항목 우선, 부족하면 미학습 항목, 그래도 부족하면 나머지로 채움
export function selectDueItems(
  items: VocabItem[],
  progressMap: Record<string, VocabProgress>,
  count: number,
  now: Date = new Date()
): VocabItem[] {
  const due: VocabItem[] = [];
  const fresh: VocabItem[] = [];
  const rest: VocabItem[] = [];

  for (const item of items) {
    const progress = progressMap[item.word];
    if (!progress) {
      fresh.push(item);
    } else if (new Date(progress.nextReviewDate).getTime() <= now.getTime()) {
      due.push(item);
    } else {
      rest.push(item);
    }
  }

  return [...due, ...fresh, ...rest].slice(0, count);
}
