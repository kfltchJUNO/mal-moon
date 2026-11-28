import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import type { WordChallengeDoc } from "@/types/jamo";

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
  const snap = await adminDb.collection("wordChallenges").orderBy("targetWord").get();
  const challenges = snap.docs.map((doc) => {
    const data = doc.data() as WordChallengeDoc;
    return {
      challengeId: doc.id,
      targetWord: data.targetWord,
      tier: data.tier,
      pronunciationAudioUrl: data.pronunciationAudioUrl ?? null,
    };
  });

  return NextResponse.json({ challenges });
}
