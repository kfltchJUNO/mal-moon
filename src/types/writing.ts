// writing 트랙 콘텐츠 타입. CLAUDE.md "작문(writing) 트랙 콘텐츠 설계" 참고.
// 스키마 초안은 writingSubmissions/{uid}/entries/{entryId}(톱레벨 컬렉션)였지만, 이 프로젝트의
// 기존 유저 서브데이터(vocabProgress/inventory/jamoInventory/characters 등)가 전부
// users/{uid}/서브컬렉션 형태라 그 컨벤션을 그대로 따라 users/{uid}/writingSubmissions/{entryId}로 둔다.
export type WritingSubmissionType = "dailySentence" | "sijo" | "letterToJamobi";

// Firestore `users/{uid}/writingSubmissions/{entryId}`
export interface WritingSubmissionDoc {
  type: WritingSubmissionType;
  prompt: string;
  content: string;
  submittedAt: number;
  aiResponse: string | null; // Gemini 피드백(dailySentence) 또는 자모비 답장(letterToJamobi)
  passed: boolean | null; // dailySentence/sijo만 해당, letterToJamobi는 항상 null
}

// Firestore `writingPrompts/{promptId}`
export interface WritingPromptDoc {
  type: "dailySentence";
  keyword: string;
  active: boolean;
}

// Firestore `users/{uid}/writingDailyCounts/{type}` — 유형별 일일 제출 횟수 제한(호출량 관리).
// KST 자정 기준 하루 단위로 리셋(date가 오늘과 다르면 count를 0으로 취급).
export interface WritingDailyCountDoc {
  date: string; // "YYYY-MM-DD" (KST 기준)
  count: number;
}

export const WRITING_DAILY_LIMIT = 3;
