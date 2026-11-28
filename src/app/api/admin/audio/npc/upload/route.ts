import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, getAdminStorageBucket } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import { findNpcVoiceCatalogEntry } from "@/lib/npcVoiceCatalog";
import { npcVoiceLineDocId } from "@/types/npcVoice";

// 단어 발음 업로드(src/app/api/admin/audio/upload/route.ts)와 동일한 제한 — 배포 소스 용량
// 문제를 여러 번 겪었던 경험 때문에 실수로 큰 파일이 올라가는 걸 막는 하드 리밋.
const MAX_AUDIO_FILE_BYTES = 1024 * 1024; // 1MiB
const ALLOWED_MIME_TYPES = ["audio/mpeg", "audio/mp3"];

function buildPublicUrl(bucketName: string, path: string): string {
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

  const npcId = formData.get("npcId");
  const lineIndexRaw = formData.get("lineIndex");
  const file = formData.get("file");

  if (typeof npcId !== "string" || npcId.length === 0) {
    return NextResponse.json({ error: "npcId가 없습니다." }, { status: 400 });
  }
  const lineIndex = typeof lineIndexRaw === "string" ? Number(lineIndexRaw) : NaN;
  if (!Number.isInteger(lineIndex) || lineIndex < 0) {
    return NextResponse.json({ error: "lineIndex가 올바르지 않습니다." }, { status: 400 });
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

  // 대사 텍스트가 Firestore가 아니라 코드(npcVoiceCatalog.ts)에 있어서, wordChallenges 업로드처럼
  // Firestore 문서 존재 여부가 아니라 카탈로그 목록으로 npcId/lineIndex 유효성을 검증한다.
  const catalogEntry = findNpcVoiceCatalogEntry(npcId);
  if (!catalogEntry) {
    return NextResponse.json({ error: "존재하지 않는 NPC입니다." }, { status: 404 });
  }
  if (lineIndex >= catalogEntry.lines.length) {
    return NextResponse.json({ error: "존재하지 않는 대사 줄입니다." }, { status: 404 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const bucket = getAdminStorageBucket();
  const docId = npcVoiceLineDocId(npcId, lineIndex);
  const storagePath = `npc-voice/${docId}.mp3`;
  await bucket.file(storagePath).save(buffer, {
    contentType: "audio/mpeg",
    metadata: { cacheControl: "public, max-age=3600" },
  });

  const voiceAudioUrl = buildPublicUrl(bucket.name, storagePath);
  const adminDb = getAdminDb();
  await adminDb.collection("npcVoiceLines").doc(docId).set({ npcId, lineIndex, voiceAudioUrl });

  return NextResponse.json({ voiceAudioUrl });
}
