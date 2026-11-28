import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import {
  GameRequestError,
  assertSpawnAccessible,
  assertSpawnNotOnCooldown,
  resolveSpawn,
  spawnKillsRef,
} from "@/lib/serverSpawn";
import { battleSessionRef, type BattleSessionDoc } from "@/lib/battleSession";

// 네임드 전투 시작 — 클라이언트는 "어느 맵의 몇 번째 스폰 포인트와 싸우는지"만 알려주고,
// 몬스터의 레벨/HP/공격력/드랍 티어/종류는 서버가 maps/{mapId}에서 직접 읽어 세션에 고정한다.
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

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const adminDb = getAdminDb();
  try {
    const spawn = await resolveSpawn(adminDb, body.mapId, body.spawnIndex, "named");
    const battleId = randomUUID();

    await adminDb.runTransaction(async (tx) => {
      const { track, progress } = await resolveActiveTrackContext(tx, adminDb, uid);
      assertSpawnAccessible(spawn, progress.level);
      const now = Date.now();
      await assertSpawnNotOnCooldown(tx, spawnKillsRef(adminDb, uid), spawn, now);

      const session: BattleSessionDoc = {
        battleId,
        track,
        mapId: spawn.mapId,
        spawnIndex: spawn.spawnIndex,
        requiredLevel: spawn.requiredLevel,
        point: spawn.point,
        forced: body.forced === true,
        startedAt: now,
      };
      tx.set(battleSessionRef(adminDb, uid), session);
    });

    return NextResponse.json({ battleId });
  } catch (err) {
    if (err instanceof GameRequestError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }
}
