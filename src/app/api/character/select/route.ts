import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { getCharacterTrack, type CharacterDoc } from "@/types/character";
import { createDefaultTrackProgressDoc } from "@/types/trackProgress";

interface SelectCharacterRequest {
  characterId: string;
}

function isValidBody(body: unknown): body is SelectCharacterRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.characterId === "string" && b.characterId.length > 0;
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
  const { characterId } = body;

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);
  const characterRef = userRef.collection("characters").doc(characterId);

  const characterSnap = await characterRef.get();
  if (!characterSnap.exists) {
    return NextResponse.json({ error: "존재하지 않는 캐릭터입니다." }, { status: 404 });
  }
  const characterData = characterSnap.data() as CharacterDoc;
  const track = getCharacterTrack(characterData);

  await userRef.set({ activeCharacterId: characterId }, { merge: true });

  // 12.17단계: 전환 시 대상 트랙의 진행도 문서가 실제로 존재하는지 확인 — 마이그레이션 이전
  // 캐릭터(track 필드가 없어 "standard"로 폴백된 경우 등) 대비 셀프힐링. 이미 있으면 아무 것도
  // 하지 않는다. 아직 어떤 API도 이 문서를 실제 게임플레이에 쓰지 않는다(과도기, CLAUDE.md 참고).
  const trackProgressRef = userRef.collection("trackProgress").doc(track);
  const trackProgressSnap = await trackProgressRef.get();
  if (!trackProgressSnap.exists) {
    await trackProgressRef.set(createDefaultTrackProgressDoc());
  }

  return NextResponse.json({ characterId, track });
}
