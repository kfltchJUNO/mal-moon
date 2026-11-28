import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import { NPC_VOICE_CATALOG } from "@/lib/npcVoiceCatalog";
import { npcVoiceLineDocId, type NpcVoiceLineDoc } from "@/types/npcVoice";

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
  const snap = await adminDb.collection("npcVoiceLines").get();
  const urlByDocId: Record<string, string> = {};
  snap.docs.forEach((doc) => {
    const data = doc.data() as NpcVoiceLineDoc;
    urlByDocId[doc.id] = data.voiceAudioUrl;
  });

  const npcs = NPC_VOICE_CATALOG.map((entry) => ({
    npcId: entry.npcId,
    npcLabel: entry.npcLabel,
    lines: entry.lines.map((text, lineIndex) => ({
      lineIndex,
      text,
      voiceAudioUrl: urlByDocId[npcVoiceLineDocId(entry.npcId, lineIndex)] ?? null,
    })),
  }));

  return NextResponse.json({ npcs });
}
