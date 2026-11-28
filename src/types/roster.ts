// 12.3단계(대규모 확장 1단계): 관리자가 학번-트랙을 미리 등록해두면, 학생이 최초 로그인 시
// 학번을 입력해 자기 계정에 트랙을 배정받는다. classRoster는 Admin SDK(관리자 API route)로만
// 쓰고, 학생 쪽 배정도 서버(/api/user/claim-roster)가 대신 조회/기록한다 — 클라이언트가 직접
// 읽거나 쓰지 않음(firestore.rules에서 allow read/write: if false).
import type { Track } from "./user";

export type { Track };

// Firestore `classRoster/{studentId}` 문서
export interface ClassRosterDoc {
  assignedTrack: Track;
  assignedBy: string; // 등록한 관리자 이메일
  createdAt: number;
  claimedByUid: string | null; // 학생이 학번을 입력해 배정받으면 그 uid로 채워짐
}
