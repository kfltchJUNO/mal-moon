// 자모 드랍 & 단어 조합 시스템 타입. CLAUDE.md "자모 드랍 & 단어 조합 시스템" 스키마 그대로.
// 대규모 확장 2단계: "grayscale"(왕초보) 최하위 티어 신규 — absoluteBeginner 트랙 전용 진입
// 지역/콘텐츠. beginner보다도 자모 종류를 더 줄인 최소 구성(자음 8종+모음 2종).
export type JamoTier = "grayscale" | "beginner" | "intermediate" | "advanced" | "topTier";

export const TIER_ORDER: JamoTier[] = ["grayscale", "beginner", "intermediate", "advanced", "topTier"];

export const TIER_LABELS: Record<JamoTier, string> = {
  grayscale: "왕초보",
  beginner: "초급",
  intermediate: "중급",
  advanced: "고급",
  topTier: "최상급",
};

export const TIER_COLORS: Record<JamoTier, string> = {
  grayscale: "#9ca3af", // 회색
  beginner: "#4ade80", // 초록
  intermediate: "#60a5fa", // 파랑
  advanced: "#c084fc", // 보라
  topTier: "#fbbf24", // 금색
};

// TIER_COLORS와 동일한 색상의 Phaser용 숫자 표현(0xRRGGBB) — React(CSS 문자열)와
// Phaser(add.circle 등 숫자 색상 인자) 양쪽에서 같은 팔레트를 쓰기 위해 별도로 둔다.
export const TIER_COLORS_NUMERIC: Record<JamoTier, number> = {
  grayscale: 0x9ca3af,
  beginner: 0x4ade80,
  intermediate: 0x60a5fa,
  advanced: 0xc084fc,
  topTier: 0xfbbf24,
};

// Firestore `users/{uid}/jamoInventory/{tier}_{jamo}`
export interface JamoInventoryDoc {
  count: number;
}

// Firestore `users/{uid}/inkDroplets/{tier}`
export interface InkDropletDoc {
  count: number;
}

export interface WordChallengeReward {
  gold: number;
  exp: number;
}

// Firestore `wordChallenges/{challengeId}` — requiredJamo는 저장하지 않고 targetWord에서
// lib/hangul.ts + lib/jamo.ts로 매번 계산한다(저장된 필드와 실제 단어가 어긋날 위험을 없앰).
export interface WordChallengeDoc {
  targetWord: string;
  tier: JamoTier;
  reward: WordChallengeReward;
  definition: string; // 티어 난이도에 맞춘 쉬운 설명(사전적 정의 그대로 쓰지 않음)
  exampleSentence: string; // 세계관 연결 예문 권장
  // 대규모 확장 3단계: 관리자가 수동 업로드한 발음 mp3의 공개 재생 URL. 기존 문서엔 필드 자체가
  // 없어 런타임엔 undefined — 소비하는 쪽은 항상 truthy 체크로 "음성 없음"을 판단한다.
  pronunciationAudioUrl: string | null;
}

export function jamoInventoryDocId(tier: JamoTier, jamo: string): string {
  return `${tier}_${jamo}`;
}
