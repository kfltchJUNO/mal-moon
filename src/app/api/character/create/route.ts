import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { PRESET_IDS, CHARACTER_NICKNAME_MAX_LENGTH, type PresetId } from "@/types/character";
import { TRACKS, type Track, type UserDoc } from "@/types/user";
import { createDefaultTrackProgressDoc } from "@/types/trackProgress";

const MAX_CHARACTER_SLOTS = 3;

interface CreateCharacterBody {
  presetId: PresetId;
  nickname: string;
  // 슬롯1(계정의 첫 캐릭터)은 서버가 계정 배정 트랙으로 강제 지정하므로 이 필드를 무시한다.
  // 슬롯2/3은 필수 — 아직 계정에서 쓰지 않은 트랙 중 하나여야 한다(중복 트랙 생성 금지).
  track?: Track;
}

function isValidBody(body: unknown): body is CreateCharacterBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.nickname !== "string") return false;
  const trimmedNickname = b.nickname.trim();
  if (!(PRESET_IDS as string[]).includes(b.presetId as string)) return false;
  if (trimmedNickname.length < 1 || trimmedNickname.length > CHARACTER_NICKNAME_MAX_LENGTH) return false;
  if (b.track !== undefined && !(TRACKS as string[]).includes(b.track as string)) return false;
  return true;
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!idToken) {
    return NextResponse.json({ error: "인증 토큰이 없습니다." }, { status: 401 });
  }

  let uid: string;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "유효하지 않은 토큰입니다." }, { status: 401 });
  }

  const body: unknown = await req.json();
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const nickname = body.nickname.trim();
  const presetId = body.presetId;
  const requestedTrack = body.track;

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  const charactersRef = userRef.collection("characters");

  let characterId: string;
  let resolvedTrack: Track;
  try {
    ({ characterId, resolvedTrack } = await adminDb.runTransaction(async (tx) => {
      // Firestore 트랜잭션은 모든 읽기가 모든 쓰기보다 먼저 끝나야 한다 — track 결정에 필요한
      // 읽기(캐릭터 목록/유저 문서)를 먼저 마친 뒤, 그 값으로 계산한 trackProgress 문서 존재
      // 여부까지 읽고 나서야 쓰기를 시작한다.
      const [existingSnap, userSnap] = await Promise.all([tx.get(charactersRef), tx.get(userRef)]);

      if (existingSnap.size >= MAX_CHARACTER_SLOTS) {
        throw new Error("SLOTS_FULL");
      }
      // 계정 안 캐릭터들끼리는 닉네임이 서로 달라야 한다(요청 사항) — 전체 유저 대상
      // 유니크니스는 아님(그건 계정 닉네임+디스크리미네이터가 이미 담당), 같은 계정 내 3슬롯만 검사.
      const isDuplicateNickname = existingSnap.docs.some(
        (doc) => (doc.data().nickname as string | undefined)?.trim() === nickname
      );
      if (isDuplicateNickname) {
        throw new Error("DUPLICATE_NICKNAME");
      }

      const userData = userSnap.data() as Partial<UserDoc> | undefined;
      const primaryTrack: Track = userData?.track ?? "standard";
      const usedTracks = new Set(
        existingSnap.docs.map((doc) => doc.data().track as Track | undefined).filter((t): t is Track => Boolean(t))
      );

      let track: Track;
      if (existingSnap.size === 0) {
        // 슬롯1: 학번(classRoster)으로 배정받았거나 기본값인 계정의 트랙으로 고정 — 클라이언트가
        // 보낸 track은 무시한다(이후 트랙 변경 불가 규칙의 시작점).
        track = primaryTrack;
      } else {
        // 슬롯2/3: 아직 이 계정에서 안 쓴 트랙 중 하나를 명시적으로 선택해야 한다.
        if (!requestedTrack) {
          throw new Error("TRACK_REQUIRED");
        }
        if (usedTracks.has(requestedTrack)) {
          throw new Error("TRACK_ALREADY_USED");
        }
        track = requestedTrack;
      }

      const trackProgressRef = userRef.collection("trackProgress").doc(track);
      const trackProgressSnap = await tx.get(trackProgressRef);

      const newRef = charactersRef.doc();
      tx.set(newRef, { presetId, nickname, createdAt: Date.now(), outfitTier: 1, pendingOutfitTier: null, track });
      // 생성 즉시 자동으로 활성 캐릭터로 지정 — 별도 선택 API 호출 없이 바로 게임으로 이어지도록
      tx.set(userRef, { activeCharacterId: newRef.id }, { merge: true });
      // 계정이 처음 쓰는 트랙이면 진행도 문서를 기본값으로 미리 만들어둔다 — 아직 어떤 API도
      // 이 문서를 읽고 쓰지 않지만(과도기), 다음 세션(API 전환) 때 바로 쓸 수 있는 상태로 준비.
      if (!trackProgressSnap.exists) {
        tx.set(trackProgressRef, createDefaultTrackProgressDoc());
      }

      return { characterId: newRef.id, resolvedTrack: track };
    }));
  } catch (err) {
    if (err instanceof Error && err.message === "SLOTS_FULL") {
      return NextResponse.json({ error: "캐릭터 슬롯이 가득 찼습니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "DUPLICATE_NICKNAME") {
      return NextResponse.json({ error: "이미 사용 중인 닉네임입니다. 다른 이름을 입력해주세요." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "TRACK_REQUIRED") {
      return NextResponse.json({ error: "체험할 트랙을 선택해주세요." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "TRACK_ALREADY_USED") {
      return NextResponse.json({ error: "이미 다른 캐릭터가 사용 중인 트랙입니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({ characterId, track: resolvedTrack });
}
