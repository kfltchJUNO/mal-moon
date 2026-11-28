import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import type { ClassRosterDoc } from "@/types/roster";

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  try {
    await requireAdmin(idToken);
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const adminDb = getAdminDb();
  const snap = await adminDb.collection("classRoster").orderBy("createdAt", "desc").get();
  const roster = snap.docs.map((doc) => ({ studentId: doc.id, ...(doc.data() as ClassRosterDoc) }));

  return NextResponse.json({ roster });
}
