// 12.19단계(캐릭터 슬롯 구조 개편 2단계 — API 전환): 게임플레이 API 9종이 공유하는 진입점.
// uid → activeCharacterId → track → trackProgress 문서를 트랜잭션 안에서 한 번에 해석한다.
// Firestore 트랜잭션은 모든 읽기가 모든 쓰기보다 먼저 끝나야 하므로, 각 라우트는 자신의
// 나머지 읽기(챌린지/카탈로그/서브컬렉션 등)보다 먼저 이 함수를 호출해야 한다 — 이 함수 자체가
// userRef→characterRef→trackProgressRef 순서로 값이 서로 의존하는 3단계 읽기라 병렬화할 수 없다.
import type { Firestore, Transaction, DocumentReference, DocumentSnapshot } from "firebase-admin/firestore";
import { getCharacterTrack, type CharacterDoc } from "@/types/character";
import type { Track } from "@/types/user";
import { normalizeTrackProgressDoc, type TrackProgressDoc } from "@/types/trackProgress";

export interface ActiveTrackContext {
  track: Track;
  characterId: string;
  /** 루트 users/{uid} 문서 스냅샷 — nickname/discriminator 등 계정 단위 필드가 필요한
   *  호출부(예: 명예의 전당)가 추가 읽기 없이 바로 꺼내 쓸 수 있도록 그대로 노출한다. */
  userSnap: DocumentSnapshot;
  trackProgressRef: DocumentReference;
  progress: TrackProgressDoc;
}

export async function resolveActiveTrackContext(
  tx: Transaction,
  adminDb: Firestore,
  uid: string
): Promise<ActiveTrackContext> {
  const userRef = adminDb.collection("users").doc(uid);
  const userSnap = await tx.get(userRef);
  const activeCharacterId = userSnap.data()?.activeCharacterId as string | null | undefined;
  if (!activeCharacterId) {
    throw new Error("NO_ACTIVE_CHARACTER");
  }

  const characterRef = userRef.collection("characters").doc(activeCharacterId);
  const characterSnap = await tx.get(characterRef);
  const characterData = characterSnap.data() as CharacterDoc | undefined;
  if (!characterData) {
    throw new Error("NO_ACTIVE_CHARACTER");
  }
  const track = getCharacterTrack(characterData);

  const trackProgressRef = userRef.collection("trackProgress").doc(track);
  const trackProgressSnap = await tx.get(trackProgressRef);
  const progress = normalizeTrackProgressDoc(trackProgressSnap.data() as Partial<TrackProgressDoc> | undefined);

  return { track, characterId: activeCharacterId, userSnap, trackProgressRef, progress };
}
