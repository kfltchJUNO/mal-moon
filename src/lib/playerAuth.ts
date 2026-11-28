// 일반 플레이어 API 공용 — 토큰 검증 + 공통 에러 응답(23단계 신규 라우트부터 사용; 기존 라우트들은
// 같은 코드를 각자 갖고 있다).
import { NextResponse, type NextRequest } from "next/server";
import { getAdminAuth } from "./firebaseAdmin";
import { GameRequestError } from "./serverSpawn";

export async function requirePlayerUid(req: NextRequest): Promise<string> {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!idToken) throw new GameRequestError("인증 토큰이 없습니다.", 401);
  try {
    return (await getAdminAuth().verifyIdToken(idToken)).uid;
  } catch {
    throw new GameRequestError("유효하지 않은 토큰입니다.", 401);
  }
}

// 인증 → 처리 → JSON 응답. 처리 중 GameRequestError/활성 캐릭터 없음은 알맞은 상태 코드로 바꾼다.
export async function handlePlayerRequest(
  req: NextRequest,
  handler: (uid: string, body: Record<string, unknown>) => Promise<unknown>
) {
  try {
    const uid = await requirePlayerUid(req);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return NextResponse.json(await handler(uid, body));
  } catch (err) {
    if (err instanceof GameRequestError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }
}
