import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import { toAdminQuestion } from "@/lib/questionAdmin";
import type { VocabItem } from "@/types/vocab";

// 22단계(서당 훈장님 문제 관리): 숨긴 문제까지 포함한 전체 문제 목록.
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

  const snap = await getAdminDb().collection("vocabulary_items").get();
  const questions = snap.docs.map((doc) => toAdminQuestion(doc.id, doc.data() as VocabItem));
  return NextResponse.json({ questions });
}
