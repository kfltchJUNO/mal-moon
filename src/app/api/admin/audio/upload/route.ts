import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, getAdminStorageBucket } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";

// 이전 세션에 배포 소스 용량 문제를 여러 번 겪었던 경험(CLAUDE.md "배포 전략" 참고) 때문에
// 실수로 큰 파일이 올라가는 걸 막는 하드 리밋 — 클라이언트에서도 동일 값으로 먼저 걸러주지만,
// 진짜 방어선은 여기(서버)다.
const MAX_AUDIO_FILE_BYTES = 1024 * 1024; // 1MiB
const ALLOWED_MIME_TYPES = ["audio/mpeg", "audio/mp3"];

function buildPublicUrl(bucketName: string, path: string): string {
  // Firebase Storage REST의 공개 다운로드 URL 형식 — storage.rules가 이 경로를 공개 read로
  // 허용하므로(pronunciation-audio/**) 별도 다운로드 토큰 없이도 이 URL이 그대로 재생 가능하다.
  return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media`;
}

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

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const challengeIdRaw = formData.get("challengeId");
  const file = formData.get("file");

  if (typeof challengeIdRaw !== "string" || challengeIdRaw.length === 0) {
    return NextResponse.json({ error: "challengeId가 없습니다." }, { status: 400 });
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "파일이 없습니다." }, { status: 400 });
  }
  if (!ALLOWED_MIME_TYPES.includes(file.type) && !file.name.toLowerCase().endsWith(".mp3")) {
    return NextResponse.json({ error: "mp3 파일만 업로드할 수 있습니다." }, { status: 400 });
  }
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    return NextResponse.json(
      { error: `파일 용량이 너무 큽니다 (${(file.size / 1024 / 1024).toFixed(2)}MB). 1MB 이하만 업로드할 수 있습니다.` },
      { status: 400 }
    );
  }

  const challengeId = challengeIdRaw;
  const adminDb = getAdminDb();
  const challengeRef = adminDb.collection("wordChallenges").doc(challengeId);
  const challengeSnap = await challengeRef.get();
  if (!challengeSnap.exists) {
    return NextResponse.json({ error: "존재하지 않는 챌린지입니다." }, { status: 404 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const bucket = getAdminStorageBucket();
  const storagePath = `pronunciation-audio/${challengeId}.mp3`;
  await bucket.file(storagePath).save(buffer, {
    contentType: "audio/mpeg",
    metadata: { cacheControl: "public, max-age=3600" },
  });

  const pronunciationAudioUrl = buildPublicUrl(bucket.name, storagePath);
  await challengeRef.set({ pronunciationAudioUrl }, { merge: true });

  return NextResponse.json({ pronunciationAudioUrl });
}
