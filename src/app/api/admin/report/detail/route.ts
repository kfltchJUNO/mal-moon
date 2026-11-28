import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import type { ClassRosterDoc } from "@/types/roster";
import type { UserDoc } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { WordChallengeDoc } from "@/types/jamo";
import type { ReportDetail } from "@/types/report";

interface DetailRequest {
  studentId: string;
}

function isValidBody(body: unknown): body is DetailRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.studentId === "string" && b.studentId.length > 0;
}

// 15단계(학습 리포트): 학생 한 명의 상세 — 자모 인벤토리 현황(0개는 제외) + 완성한 단어 목록
// (완료 시 저장했던 definition/exampleSentence를 wordChallenges에서 그대로 다시 조회).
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

  const body: unknown = await req.json();
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const { studentId } = body;

  const adminDb = getAdminDb();
  const rosterSnap = await adminDb.collection("classRoster").doc(studentId).get();
  if (!rosterSnap.exists) {
    return NextResponse.json({ error: "등록되지 않은 학번입니다." }, { status: 404 });
  }
  const roster = rosterSnap.data() as ClassRosterDoc;

  if (!roster.claimedByUid) {
    const detail: ReportDetail = {
      studentId,
      assignedTrack: roster.assignedTrack,
      claimedByUid: null,
      nickname: null,
      discriminator: null,
      jamoInventory: [],
      completedWords: [],
    };
    return NextResponse.json(detail);
  }

  const uid = roster.claimedByUid;
  const trackProgressRef = adminDb.collection("users").doc(uid).collection("trackProgress").doc(roster.assignedTrack);

  const [userSnap, trackProgressSnap, jamoInventorySnap] = await Promise.all([
    adminDb.collection("users").doc(uid).get(),
    trackProgressRef.get(),
    trackProgressRef.collection("jamoInventory").get(),
  ]);

  const userData = userSnap.data() as Partial<UserDoc> | undefined;
  const progress = trackProgressSnap.data() as Partial<TrackProgressDoc> | undefined;
  const completedWordChallengeIds = progress?.completedWordChallengeIds ?? [];

  const jamoInventory = jamoInventorySnap.docs
    .map((doc) => ({ docId: doc.id, count: (doc.data().count as number | undefined) ?? 0 }))
    .filter((entry) => entry.count > 0);

  // completedWordChallengeIds는 콘텐츠 전체 규모상 최대 수십 개 수준이라, wordChallenges
  // 컬렉션 전체를 긁어와 필터링하는 대신 개별 문서를 병렬로 조회한다(읽기 문서 수가 더 적음).
  const completedWords = (
    await Promise.all(
      completedWordChallengeIds.map(async (challengeId) => {
        const snap = await adminDb.collection("wordChallenges").doc(challengeId).get();
        if (!snap.exists) return null;
        const data = snap.data() as WordChallengeDoc;
        return {
          challengeId,
          targetWord: data.targetWord,
          definition: data.definition,
          exampleSentence: data.exampleSentence,
        };
      })
    )
  ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const detail: ReportDetail = {
    studentId,
    assignedTrack: roster.assignedTrack,
    claimedByUid: uid,
    nickname: userData?.nickname ?? null,
    discriminator: userData?.discriminator ?? null,
    jamoInventory,
    completedWords,
  };

  return NextResponse.json(detail);
}
