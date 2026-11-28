import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";

interface ClaimOutfitGiftRequest {
  characterId: string;
}

function isValidBody(body: unknown): body is ClaimOutfitGiftRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.characterId === "string" && b.characterId.length > 0;
}

// 11단계: 자모비 선물 대사가 끝난 시점에 클라이언트가 호출 — /api/battle/result가 레벨 5/10을
// 넘길 때 걸어둔 pendingOutfitTier를 실제 outfitTier로 확정 반영한다. 대사를 보기 전까지는
// 렌더링이 바뀌지 않아야 해서(CLAUDE.md 결정사항) 레벨업 시점에 바로 outfitTier를 올리지 않고
// 이 단계를 거친다.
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
  const charRef = adminDb.collection("users").doc(uid).collection("characters").doc(characterId);

  const outfitTier = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(charRef);
    if (!snap.exists) throw new Error("NOT_FOUND");
    const data = snap.data() as { outfitTier?: number; pendingOutfitTier?: number | null };
    const pending = data.pendingOutfitTier ?? null;
    if (pending === null) throw new Error("NO_PENDING_GIFT");
    tx.set(charRef, { outfitTier: pending, pendingOutfitTier: null }, { merge: true });
    return pending;
  }).catch((err) => {
    if (err instanceof Error && err.message === "NOT_FOUND") return "NOT_FOUND" as const;
    if (err instanceof Error && err.message === "NO_PENDING_GIFT") return "NO_PENDING_GIFT" as const;
    throw err;
  });

  if (outfitTier === "NOT_FOUND") {
    return NextResponse.json({ error: "존재하지 않는 캐릭터입니다." }, { status: 404 });
  }
  if (outfitTier === "NO_PENDING_GIFT") {
    return NextResponse.json({ error: "대기 중인 복장 선물이 없습니다." }, { status: 400 });
  }

  return NextResponse.json({ outfitTier });
}
