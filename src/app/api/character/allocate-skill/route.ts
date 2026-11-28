import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { SKILL_DEFS } from "@/lib/skills";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import type { TrackProgressDoc } from "@/types/trackProgress";

interface AllocateSkillRequest {
  skillId: string;
}

function isValidBody(body: unknown): body is AllocateSkillRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.skillId === "string" && b.skillId in SKILL_DEFS;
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
  const { skillId } = body;
  const skillDef = SKILL_DEFS[skillId]; // 서버가 코드 상수로 랭크 상한을 검증 — 클라이언트 값 불신

  const adminDb = getAdminDb();

  let updated: TrackProgressDoc;
  try {
    updated = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): skillPoints/learnedSkills는 trackProgress/{track}에서 관리.
      const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);

      if (progress.skillPoints <= 0) {
        throw new Error("NO_SKILL_POINTS");
      }
      const currentRank = progress.learnedSkills[skillId] ?? 0;
      if (currentRank >= skillDef.maxRank) {
        throw new Error("MAX_RANK");
      }

      const learnedSkills = { ...progress.learnedSkills, [skillId]: currentRank + 1 };
      const next: TrackProgressDoc = { ...progress, learnedSkills, skillPoints: progress.skillPoints - 1 };
      tx.set(trackProgressRef, next, { merge: true });
      return next;
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NO_SKILL_POINTS") {
      return NextResponse.json({ error: "분배 가능한 스킬 포인트가 없습니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "MAX_RANK") {
      return NextResponse.json({ error: "이미 최대 랭크입니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({
    learnedSkills: updated.learnedSkills,
    skillPoints: updated.skillPoints,
  });
}
