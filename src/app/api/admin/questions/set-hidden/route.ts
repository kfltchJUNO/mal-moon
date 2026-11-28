import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";

// 22단계(서당 훈장님 문제 관리): 문제 숨기기/다시 보이기. 학생 복습 기록이 word로 연결돼 있어
// 삭제 대신 숨긴다 — 숨긴 문제는 학생 문제 큐(play/page.tsx)에서 빠진다.
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  let adminEmail: string;
  try {
    adminEmail = (await requireAdmin(idToken)).email;
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const body = (await req.json().catch(() => null)) as { id?: unknown; hidden?: unknown } | null;
  if (!body || typeof body.id !== "string" || !/^[^/]{1,200}$/.test(body.id) || typeof body.hidden !== "boolean") {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const ref = getAdminDb().collection("vocabulary_items").doc(body.id);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "존재하지 않는 문제입니다." }, { status: 404 });
  }
  await ref.update({ hidden: body.hidden, updatedAt: new Date().toISOString(), updatedBy: adminEmail });
  return NextResponse.json({ id: body.id, hidden: body.hidden });
}
