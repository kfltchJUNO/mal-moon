import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import type { Track } from "@/types/user";
import type { ClassRosterDoc } from "@/types/roster";

const TRACKS: Track[] = ["absoluteBeginner", "standard", "writing"];
const STUDENT_ID_MAX_LENGTH = 30;

interface RegisterRosterBody {
  studentId: string;
  track: Track;
}

function isValidBody(body: unknown): body is RegisterRosterBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.studentId !== "string") return false;
  const trimmed = b.studentId.trim();
  return trimmed.length >= 1 && trimmed.length <= STUDENT_ID_MAX_LENGTH && (TRACKS as string[]).includes(b.track as string);
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  let admin: { uid: string; email: string };
  try {
    admin = await requireAdmin(idToken);
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const body: unknown = await req.json();
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const studentId = body.studentId.trim();

  const adminDb = getAdminDb();
  const rosterRef = adminDb.collection("classRoster").doc(studentId);

  const existing = await rosterRef.get();
  if (existing.exists) {
    return NextResponse.json({ error: "이미 등록된 학번입니다." }, { status: 400 });
  }

  const doc: ClassRosterDoc = {
    assignedTrack: body.track,
    assignedBy: admin.email,
    createdAt: Date.now(),
    claimedByUid: null,
  };
  await rosterRef.set(doc);

  return NextResponse.json({ studentId, ...doc });
}
