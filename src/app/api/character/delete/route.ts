import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";

interface DeleteCharacterRequest {
  characterId: string;
}

function isValidBody(body: unknown): body is DeleteCharacterRequest {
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
  const charactersRef = userRef.collection("characters");
  const characterRef = charactersRef.doc(characterId);

  let activeCharacterId: string | null;
  try {
    activeCharacterId = await adminDb.runTransaction(async (tx) => {
      const characterSnap = await tx.get(characterRef);
      if (!characterSnap.exists) {
        throw new Error("NOT_FOUND");
      }

      const userSnap = await tx.get(userRef);
      const currentActiveId = (userSnap.data()?.activeCharacterId as string | null | undefined) ?? null;

      // 삭제 대상이 현재 활성 캐릭터였다면, 남은 캐릭터 중 하나로 자동 전환(없으면 null —
      // /play 페이지의 기존 activeCharacterId 가드가 /characters로 돌려보낸다).
      let nextActiveId = currentActiveId;
      if (currentActiveId === characterId) {
        const allCharsSnap = await tx.get(charactersRef);
        const remaining = allCharsSnap.docs.filter((d) => d.id !== characterId);
        nextActiveId = remaining.length > 0 ? remaining[0].id : null;
      }

      tx.delete(characterRef);
      if (nextActiveId !== currentActiveId) {
        tx.set(userRef, { activeCharacterId: nextActiveId }, { merge: true });
      }
      return nextActiveId;
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NOT_FOUND") {
      return NextResponse.json({ error: "존재하지 않는 캐릭터입니다." }, { status: 404 });
    }
    throw err;
  }

  return NextResponse.json({ characterId, activeCharacterId });
}
