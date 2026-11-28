import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import type { UserSettings } from "@/types/user";

function isValidBody(body: unknown): body is UserSettings {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.bgmVolume === "number" &&
    b.bgmVolume >= 0 &&
    b.bgmVolume <= 1 &&
    typeof b.bgmMuted === "boolean" &&
    typeof b.sfxVolume === "number" &&
    b.sfxVolume >= 0 &&
    b.sfxVolume <= 1 &&
    typeof b.sfxMuted === "boolean"
  );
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

  const adminDb = getAdminDb();
  await adminDb.collection("users").doc(uid).set({ settings: body }, { merge: true });

  return NextResponse.json({ settings: body });
}
