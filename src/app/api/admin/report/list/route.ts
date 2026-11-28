import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import type { ClassRosterDoc } from "@/types/roster";
import type { UserDoc } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { LeaderboardStatsDoc } from "@/types/leaderboard";
import type { ReportRow } from "@/types/report";

// 15단계(학습 리포트): classRoster를 기준으로 학생 목록을 만들고, 각 학생이 실제로 배정받았으면
// (claimedByUid 존재) trackProgress/leaderboardStats에서 진행도 요약을 붙여 반환한다.
// classRoster.assignedTrack을 그대로 trackProgress 문서 id로 쓴다 — 학생의 첫(사실상 유일한)
// 캐릭터는 항상 이 트랙으로 강제 배정되므로(12.17단계 결정사항) 캐릭터 문서를 별도 조회하지
// 않아도 어떤 trackProgress를 봐야 하는지 이미 알 수 있다.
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
  const rosterSnap = await adminDb.collection("classRoster").orderBy("createdAt", "desc").get();

  const rows: ReportRow[] = await Promise.all(
    rosterSnap.docs.map(async (docSnap) => {
      const roster = docSnap.data() as ClassRosterDoc;
      const studentId = docSnap.id;

      if (!roster.claimedByUid) {
        return {
          studentId,
          assignedTrack: roster.assignedTrack,
          claimedByUid: null,
          nickname: null,
          discriminator: null,
          level: null,
          exp: null,
          combatPower: null,
          wordsCreatedCount: null,
          monstersDefeatedCount: null,
          lastActiveAt: null,
        };
      }

      const uid = roster.claimedByUid;
      const [userSnap, trackProgressSnap, leaderboardSnap] = await Promise.all([
        adminDb.collection("users").doc(uid).get(),
        adminDb.collection("users").doc(uid).collection("trackProgress").doc(roster.assignedTrack).get(),
        adminDb.collection("leaderboardStats").doc(uid).get(),
      ]);

      const userData = userSnap.data() as Partial<UserDoc> | undefined;
      const progress = trackProgressSnap.data() as Partial<TrackProgressDoc> | undefined;
      const leaderboard = leaderboardSnap.data() as Partial<LeaderboardStatsDoc> | undefined;

      return {
        studentId,
        assignedTrack: roster.assignedTrack,
        claimedByUid: uid,
        nickname: userData?.nickname ?? null,
        discriminator: userData?.discriminator ?? null,
        level: progress?.level ?? null,
        exp: progress?.exp ?? null,
        combatPower: progress?.combatPower ?? null,
        wordsCreatedCount: progress?.wordsCreatedCount ?? null,
        monstersDefeatedCount: progress?.monstersDefeatedCount ?? null,
        // leaderboardStats/{uid}는 트랙별로 분리된 문서가 아니라 계정당 하나뿐이라, 학생이 여러
        // 트랙을 넘나들며 플레이했다면 "이 트랙에서의 마지막 활동"이 아니라 "계정 전체에서 가장
        // 최근에 진행도가 갱신된 시각"이 된다 — 학교 환경에서는 학생 1명당 트랙 1개가 보통이라
        // 실질적으로 거의 항상 같은 의미다(CLAUDE.md 결정사항 참고).
        lastActiveAt: leaderboard?.updatedAt ?? null,
      };
    })
  );

  return NextResponse.json({ rows });
}
