// 22단계(서당 훈장님 문제 관리): 관리자가 게임 안에서 vocabulary_items를 추가/수정/숨기는 기능의
// 공용 규칙 — 관리 창(클라이언트)과 API(서버)가 같은 검사를 쓴다(서버 검사가 진짜 방어선).
import type { ContentType, VocabItem } from "@/types/vocab";

// 관리자에겐 difficulty/contentType 대신 "어느 학생이 받는 문제인지"로 보여준다 —
// play/page.tsx의 트랙별 문제 필터와 정확히 같은 조합이어야 한다.
export type QuestionKind = "standardVocab" | "beginnerVocab" | "particleFill" | "greetingChoice";

export const QUESTION_KINDS: { kind: QuestionKind; label: string; difficulty: string; contentType: ContentType }[] = [
  { kind: "standardVocab", label: "어휘 (표준 트랙)", difficulty: "common", contentType: "vocab" },
  { kind: "beginnerVocab", label: "어휘 (왕초보 트랙)", difficulty: "grayscale", contentType: "vocab" },
  { kind: "particleFill", label: "조사 넣기 (왕초보 트랙)", difficulty: "grayscale", contentType: "particleFill" },
  { kind: "greetingChoice", label: "인사말 고르기 (왕초보 트랙)", difficulty: "grayscale", contentType: "greetingChoice" },
];

export function kindOf(difficulty: string, contentType: ContentType | undefined): QuestionKind | null {
  const type = contentType ?? "vocab";
  return QUESTION_KINDS.find((k) => k.difficulty === difficulty && k.contentType === type)?.kind ?? null;
}

export const BLANK_MARKER = "___";
export const CHOICE_COUNT = 4;
const MAX_SENTENCE_LENGTH = 200;
const MAX_MEANING_LENGTH = 100;
const MAX_CHOICE_LENGTH = 30;

export interface QuestionDraft {
  exampleSentence: string;
  meaning: string;
  choices: string[];
  answer: string;
}

export interface AdminQuestion extends QuestionDraft {
  id: string;
  word: string;
  kind: QuestionKind | null; // 위 4종에 안 맞는 예외 데이터면 null(목록엔 보이되 종류 변경 불가)
  difficulty: string;
  contentType: ContentType;
  hidden: boolean;
}

export function toAdminQuestion(id: string, item: VocabItem): AdminQuestion {
  const contentType = item.contentType ?? "vocab";
  return {
    id,
    word: item.word,
    kind: kindOf(item.difficulty, contentType),
    difficulty: item.difficulty,
    contentType,
    exampleSentence: item.exampleSentence,
    meaning: item.meaning,
    choices: item.choices,
    answer: item.answer,
    hidden: item.hidden === true,
  };
}

// 공백을 정리한 사본과 첫 번째 오류 메시지(없으면 null)를 돌려준다.
export function normalizeDraft(draft: QuestionDraft): { draft: QuestionDraft; error: string | null } {
  const clean: QuestionDraft = {
    exampleSentence: draft.exampleSentence.trim(),
    meaning: draft.meaning.trim(),
    choices: draft.choices.map((c) => c.trim()),
    answer: draft.answer.trim(),
  };
  const error = (() => {
    if (!clean.exampleSentence) return "문제 문장을 입력하세요.";
    if (clean.exampleSentence.length > MAX_SENTENCE_LENGTH) return `문제 문장은 ${MAX_SENTENCE_LENGTH}자 이하로 입력하세요.`;
    if (!clean.exampleSentence.includes(BLANK_MARKER)) return `문제 문장에 빈칸(${BLANK_MARKER})을 넣어주세요.`;
    if (!clean.meaning) return "뜻/설명을 입력하세요.";
    if (clean.meaning.length > MAX_MEANING_LENGTH) return `뜻/설명은 ${MAX_MEANING_LENGTH}자 이하로 입력하세요.`;
    if (clean.choices.length !== CHOICE_COUNT) return `보기는 ${CHOICE_COUNT}개여야 합니다.`;
    if (clean.choices.some((c) => !c)) return "보기를 모두 채워주세요.";
    if (clean.choices.some((c) => c.length > MAX_CHOICE_LENGTH)) return `보기는 ${MAX_CHOICE_LENGTH}자 이하로 입력하세요.`;
    if (new Set(clean.choices).size !== clean.choices.length) return "같은 보기가 두 번 들어가 있습니다.";
    if (!clean.choices.includes(clean.answer)) return "정답은 보기 중 하나여야 합니다.";
    return null;
  })();
  return { draft: clean, error };
}
