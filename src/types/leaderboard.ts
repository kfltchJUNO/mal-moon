// 명예의 전당 — Firestore `leaderboardStats/{uid}` 공개 읽기 전용 문서.
// users/{uid} 전체를 공개로 노출하지 않기 위해 표시에 필요한 최소 필드만 별도 컬렉션으로 분리.
export interface LeaderboardStatsDoc {
  nickname: string;
  discriminator: string;
  wordsCreatedCount: number;
  combatPower: number;
  level: number;
  updatedAt: number;
}

export type LeaderboardCategory = "wordsCreatedCount" | "combatPower" | "level";

export const LEADERBOARD_CATEGORIES: { key: LeaderboardCategory; label: string }[] = [
  { key: "wordsCreatedCount", label: "단어왕" },
  { key: "combatPower", label: "전투왕" },
  { key: "level", label: "성장왕" },
];
