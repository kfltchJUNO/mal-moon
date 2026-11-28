import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { loadAchievementContext, evaluateNewlyUnlocked } from "@/lib/achievementUnlock";
import { BESTIARY_NAME_BY_TYPE } from "@/lib/bestiary";
import type { TrackProgressDoc } from "@/types/trackProgress";

// 15단계(도전 과제/도감) — 커먼몹(일필휘지전) 처치 전용 기록 엔드포인트.
//
// /api/battle/result(네임드)와 달리 별도 라우트로 분리한 이유: 네임드는 "승리 응답 = 그 즉시
// 처치 확정"이라 기존 트랜잭션에 자연스럽게 끼워 넣을 수 있지만, 커먼몹은 몬스터 HP를
// 클라이언트가 로컬로 들고 있다가(QuickBattlePanel) 이번 답변의 데미지를 서버 응답으로 받은
// "이후"에야 "이 답변이 마지막 타격이었는지" 알 수 있다 — 즉 /api/quickBattle/answer 요청을
// 보내는 시점에는 아직 킬인지 미리 알 방법이 없다(데미지 자체가 그 응답에서야 확정됨). 요청
// 전에 클라이언트가 예측해서 같이 보내는 방식도 검토했으나, computeQuickBattleDamage 예측이
// 서버 계산과 어긋나면(반올림 등) 카운트가 실제 처치 없이 오르거나 반대로 누락될 수 있어 —
// "정답 처리 → 데미지 확인 → HP<=0이면 이 엔드포인트 별도 호출"로 완전히 분리했다.
//
// 골드/자모 같은 실제 보상과 무관한 순수 기록(도감/업적)이라, 서버가 클라이언트로부터 받은
// monsterType 자체의 진위(정말 그 몬스터와 싸우고 있었는지)는 검증하지 않는다 — 조작해도
// 얻는 이득이 "도감에 몬스터가 조금 일찍 뜨는 것" 정도뿐이라 실제 재화를 다루는 다른 API의
// "서버 최종 검증" 원칙과는 리스크 수준이 다르다고 판단(CLAUDE.md 결정사항 참고).
interface RecordDefeatRequest {
  monsterType: string;
}

function isValidBody(body: unknown): body is RecordDefeatRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.monsterType === "string" && b.monsterType.length > 0;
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
  const { monsterType } = body;

  const adminDb = getAdminDb();

  let result;
  try {
    result = await adminDb.runTransaction(async (tx) => {
      const { trackProgressRef, progress: initialProgress } = await resolveActiveTrackContext(tx, adminDb, uid);
      const achievementContext = await loadAchievementContext(tx, adminDb, trackProgressRef);
      const defeatedMonsterRef = trackProgressRef.collection("defeatedMonsters").doc(monsterType);
      const defeatedMonsterSnap = await tx.get(defeatedMonsterRef);

      const progress: TrackProgressDoc = {
        ...initialProgress,
        monstersDefeatedCount: initialProgress.monstersDefeatedCount + 1,
      };

      if (!defeatedMonsterSnap.exists) {
        tx.set(defeatedMonsterRef, {
          name: BESTIARY_NAME_BY_TYPE[monsterType] ?? monsterType,
          firstDefeatedAt: Date.now(),
        });
      }

      const unlockedAchievements = evaluateNewlyUnlocked(
        achievementContext,
        {
          level: progress.level,
          wordsCreatedCount: progress.wordsCreatedCount,
          monstersDefeatedCount: progress.monstersDefeatedCount,
        },
        { won: true }
      );
      unlockedAchievements.forEach((a) => {
        tx.set(trackProgressRef.collection("unlockedAchievements").doc(a.id), { unlockedAt: Date.now() });
      });

      tx.set(trackProgressRef, { monstersDefeatedCount: progress.monstersDefeatedCount }, { merge: true });

      return { monstersDefeatedCount: progress.monstersDefeatedCount, unlockedAchievements };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
