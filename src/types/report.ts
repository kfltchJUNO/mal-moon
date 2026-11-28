// 15단계(학습 리포트, /admin/report) — 관리자용 학생 진행도 요약/상세 API 응답 타입.
import type { Track } from "@/types/user";

// classRoster 기준으로 학생 한 명을 나타내는 한 행. claimedByUid가 null이면 아직 학번만
// 등록됐을 뿐 학생이 실제로 배정받지 않은 상태라 진행도 필드는 전부 null.
export interface ReportRow {
  studentId: string;
  assignedTrack: Track;
  claimedByUid: string | null;
  nickname: string | null;
  discriminator: string | null;
  level: number | null;
  exp: number | null;
  combatPower: number | null;
  wordsCreatedCount: number | null;
  monstersDefeatedCount: number | null;
  // leaderboardStats/{uid}.updatedAt을 그대로 재사용한 "마지막 활동 시각" 근사치 — 정확한 트랙별
  // 타임스탬프 필드가 TrackProgressDoc에 없어서 쓰는 대체값이다(CLAUDE.md 결정사항 참고).
  lastActiveAt: number | null;
}

export interface ReportDetailJamoEntry {
  docId: string; // "{tier}_{jamo}"
  count: number;
}

export interface ReportDetailCompletedWord {
  challengeId: string;
  targetWord: string;
  definition: string;
  exampleSentence: string;
}

export interface ReportDetail {
  studentId: string;
  assignedTrack: Track;
  claimedByUid: string | null;
  nickname: string | null;
  discriminator: string | null;
  jamoInventory: ReportDetailJamoEntry[];
  completedWords: ReportDetailCompletedWord[];
}
