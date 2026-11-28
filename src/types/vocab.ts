export type QuestionType = "fillBlank";

// 대규모 확장 2단계: 문제 유형. "vocab"이 기존 콘텐츠 그대로 유지되는 기본값이고,
// "particleFill"(조사 넣기)/"greetingChoice"(인사말 고르기)는 absoluteBeginner 트랙 전용
// 신규 유형이다. 셋 다 exampleSentence(문장/상황 설명) + choices(후보) + answer(정답 문자열)
// 구조를 그대로 쓰므로 combat.ts/BattleScene/QuickBattlePanel의 채점 로직은 변경이 필요 없다.
export type ContentType = "vocab" | "particleFill" | "greetingChoice";

// Firestore `vocabulary_items/{word}` 문서
export interface VocabItem {
  word: string;
  meaning: string;
  exampleSentence: string;
  difficulty: string;
  questionType: QuestionType;
  choices: string[];
  answer: string;
  contentType?: ContentType; // 기존 문서엔 필드가 없음 — getContentType()으로 "vocab" 기본값 처리
  // 22단계: 관리자가 훈장님 문제 관리 창에서 숨긴 문제(학생 문제 큐에서 제외). 학생 복습 기록(SRS)이
  // word로 연결돼 있어 삭제하지 않고 숨긴다. 기존 문서엔 필드 없음 = 보임.
  hidden?: boolean;
}

// 기존 문서(필드 없음)를 "vocab"으로 취급하는 정규화 헬퍼 — normalizeUserDoc과 동일 패턴.
export function getContentType(item: Pick<VocabItem, "contentType">): ContentType {
  return item.contentType ?? "vocab";
}

export const CONTENT_TYPE_PROMPT_LABELS: Record<ContentType, { attack: string; defense: string }> = {
  vocab: { attack: "공격 턴 — 빈칸에 알맞은 단어는?", defense: "방어 턴 — 빈칸에 알맞은 단어는?" },
  particleFill: { attack: "공격 턴 — 빈칸에 알맞은 조사는?", defense: "방어 턴 — 빈칸에 알맞은 조사는?" },
  greetingChoice: { attack: "공격 턴 — 알맞은 인사말은?", defense: "방어 턴 — 알맞은 인사말은?" },
};

// Firestore `users/{uid}/vocabProgress/{itemId}` 문서
// CLAUDE.md 핵심 필드 + SM-2 계산에 필요한 repetitions/intervalDays 추가
export interface VocabProgress {
  correctCount: number;
  wrongCount: number;
  easeFactor: number;
  repetitions: number;
  intervalDays: number;
  lastReviewedAt: string;
  nextReviewDate: string;
}
