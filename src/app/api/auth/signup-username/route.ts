import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { isValidUsernameFormat } from "@/lib/username";

// 12.18단계: 클라이언트가 이미 Firebase Auth 계정을 만든 뒤(합성 이메일로
// createUserWithEmailAndPassword 성공) 호출 — 여기서는 usernames/{username}→uid 매핑 문서를
// 트랜잭션으로 재확인 후 생성하고 users/{uid}.username을 채운다. 실제 계정 유일성은 이미
// Firebase Auth의 이메일 유일성이 보장하므로(같은 아이디 = 같은 합성 이메일 = 두 번째
// createUserWithEmailAndPassword는 그 자체로 실패), 이 트랜잭션은 "재확인" 성격의 방어적
// 안전장치에 가깝다 — 요청대로 동시 가입 경합에 대비해 그대로 구현.
interface SignupUsernameBody {
  username: string;
}

function isValidBody(body: unknown): body is SignupUsernameBody {
  if (!body || typeof body !== "object") return false;
  return typeof (body as Record<string, unknown>).username === "string";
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
  const username = body.username.trim().toLowerCase();
  if (!isValidUsernameFormat(username)) {
    return NextResponse.json({ error: "아이디 형식이 올바르지 않습니다." }, { status: 400 });
  }

  const adminDb = getAdminDb();
  const usernameRef = adminDb.collection("usernames").doc(username);
  const userRef = adminDb.collection("users").doc(uid);

  try {
    await adminDb.runTransaction(async (tx) => {
      const usernameSnap = await tx.get(usernameRef);

      if (usernameSnap.exists) {
        const existingUid = usernameSnap.data()?.uid as string | undefined;
        if (existingUid !== uid) {
          throw new Error("USERNAME_TAKEN");
        }
        // 같은 uid가 이미 이 아이디를 소유 — 네트워크 재시도 등으로 인한 중복 호출, 그대로 성공 처리.
      } else {
        tx.set(usernameRef, { uid, createdAt: Date.now() });
      }

      // 12.19단계(API 전환): 예전엔 users/{uid} 전체를 읽어 normalizeUserDoc() 기본값과 합친 뒤
      // 통째로 merge 쓰기했다(set-nickname과 동일 패턴) — 게임플레이 진행도가 trackProgress로
      // 옮겨간 지금은 그 읽기 자체가 불필요해졌고, 계속 썼다면 루트에 남은(더 이상 안 쓰이는)
      // 필드를 매번 기본값으로 덮어쓰는 사고로 이어졌을 것이다. 바뀐 필드만 정확히 쓴다.
      tx.set(userRef, { username }, { merge: true });
    });
  } catch (err) {
    if (err instanceof Error && err.message === "USERNAME_TAKEN") {
      return NextResponse.json({ error: "이미 사용 중인 아이디입니다." }, { status: 409 });
    }
    throw err;
  }

  return NextResponse.json({ username });
}
