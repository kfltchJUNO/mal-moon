// 네임드 전투 세션 — /api/battle/start가 서버의 맵 데이터로 상대 몬스터를 확정해 기록해두고,
// /api/battle/result는 이 기록만 믿는다(클라이언트가 보낸 몬스터 레벨/드랍 티어/종류는 받지 않음).
// 계정당 진행 중인 전투는 하나뿐이고, 결과 처리 시 삭제되는 1회용이다.
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import type { MapSpawnPoint } from "@/types/map";
import type { Track } from "@/types/user";

export interface BattleSessionDoc {
  battleId: string;
  track: Track;
  mapId: string;
  spawnIndex: number;
  requiredLevel: number;
  point: MapSpawnPoint;
  forced: boolean;
  startedAt: number;
}

// 한 전투에서 주고받을 수 있는 최대 턴 수 — 정상 전투는 많아야 20~30턴이라 넉넉한 상한.
// 상한이 없으면 거대한 배열 하나로 트랜잭션 읽기(턴마다 SRS 문서)가 폭증할 수 있다.
export const MAX_BATTLE_TURNS = 60;

// BattleScene은 답변 후 다음 문제까지 TURN_PACING_MS(800ms)를 기다린다 — 서버 시계로 잰
// 세션 시작~결과 사이 시간은 그보다 항상 길어야 하므로, 오차 여유를 둔 700ms를 하한으로 쓴다.
export const MIN_TURN_INTERVAL_MS = 700;

// 시작만 해두고 방치한 세션은 무효 처리.
export const BATTLE_SESSION_MAX_AGE_MS = 30 * 60 * 1000;

export function battleSessionRef(adminDb: Firestore, uid: string): DocumentReference {
  return adminDb.collection("users").doc(uid).collection("battleSessions").doc("current");
}
