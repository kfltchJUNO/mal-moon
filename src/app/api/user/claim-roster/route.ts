import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import type { ClassRosterDoc } from "@/types/roster";

const STUDENT_ID_MAX_LENGTH = 30;

interface ClaimRosterBody {
  studentId: string;
}

function isValidBody(body: unknown): body is ClaimRosterBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.studentId !== "string") return false;
  const trimmed = b.studentId.trim();
  return trimmed.length >= 1 && trimmed.length <= STUDENT_ID_MAX_LENGTH;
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
  const studentId = body.studentId.trim();

  const adminDb = getAdminDb();
  const rosterRef = adminDb.collection("classRoster").doc(studentId);
  const userRef = adminDb.collection("users").doc(uid);

  const result = await adminDb.runTransaction(async (tx) => {
    const rosterSnap = await tx.get(rosterRef);
    if (!rosterSnap.exists) {
      return { outcome: "NOT_FOUND" as const };
    }
    const roster = rosterSnap.data() as ClassRosterDoc;

    // 이미 다른 uid에 배정된 학번이면 거부. 같은 uid가 재시도한 경우(멱등)는 그대로 성공 처리.
    if (roster.claimedByUid && roster.claimedByUid !== uid) {
      return { outcome: "ALREADY_CLAIMED" as const };
    }
    if (roster.claimedByUid !== uid) {
      tx.set(rosterRef, { claimedByUid: uid }, { merge: true });
      tx.set(userRef, { track: roster.assignedTrack }, { merge: true });
    }
    return { outcome: "OK" as const, track: roster.assignedTrack };
  });

  if (result.outcome === "NOT_FOUND") {
    return NextResponse.json({ error: "존재하지 않는 학번입니다.", found: false }, { status: 404 });
  }
  if (result.outcome === "ALREADY_CLAIMED") {
    return NextResponse.json({ error: "이미 다른 계정에 배정된 학번입니다." }, { status: 400 });
  }

  return NextResponse.json({ found: true, track: result.track });
}
