import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";

const NICKNAME_MAX_LENGTH = 12;

interface SetNicknameRequest {
  nickname: string;
}

function isValidBody(body: unknown): body is SetNicknameRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.nickname !== "string") return false;
  const trimmed = b.nickname.trim();
  return trimmed.length >= 1 && trimmed.length <= NICKNAME_MAX_LENGTH;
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
    return NextResponse.json({ error: "닉네임은 1~12자여야 합니다." }, { status: 400 });
  }
  const nickname = body.nickname.trim();
  // 닉네임 자체는 중복을 허용하고, 뒤에 붙는 4자리 숫자로만 구분한다(디스크리미네이터) —
  // 그래서 유니크니스 조회 없이 매번 새로 굴려도 안전하다.
  const discriminator = String(Math.floor(1000 + Math.random() * 9000));

  const adminDb = getAdminDb();
  const userRef = adminDb.collection("users").doc(uid);

  // 12.19단계(API 전환): 예전엔 normalizeUserDoc()으로 문서 전체를 기본값과 병합한 뒤
  // {...user, nickname, discriminator}로 통째로 merge 쓰기했다 — 게임플레이 진행도가 이제
  // trackProgress로 옮겨간 상태에서 이 패턴을 그대로 쓰면 루트에 남아있는(더 이상 쓰이지 않는)
  // level/gold 등 필드를 매번 normalizeUserDoc()의 기본값으로 덮어써 버리는 사고가 난다.
  // 바뀐 두 필드만 정확히 쓰도록 좁혔다 — 문서가 없는 최초 접속 유저도 merge:true라 그대로
  // 생성되고, 나머지 필드는 클라이언트의 normalizeUserDoc()이 읽기 시점에 기본값으로 채운다.
  await userRef.set({ nickname, discriminator }, { merge: true });

  return NextResponse.json({ nickname, discriminator });
}
