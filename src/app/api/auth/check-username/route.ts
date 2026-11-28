import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { isValidUsernameFormat, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/username";

// 12.18단계: 아이디 중복 실시간 확인. 가입 폼이 아직 계정을 만들기 전(비로그인 상태)에
// 호출해야 해서 인증 토큰을 요구하지 않는다 — usernames/{username} 존재 여부만 노출하는
// 낮은 민감도의 조회라 공개 API로 두었다(다른 카탈로그류 공개 읽기와 같은 수준).
interface CheckUsernameBody {
  username: string;
}

function isValidBody(body: unknown): body is CheckUsernameBody {
  if (!body || typeof body !== "object") return false;
  return typeof (body as Record<string, unknown>).username === "string";
}

export async function POST(req: NextRequest) {
  const body: unknown = await req.json();
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const username = body.username.trim().toLowerCase();

  if (!isValidUsernameFormat(username)) {
    return NextResponse.json({
      available: false,
      reason: `아이디는 영문 소문자+숫자 ${USERNAME_MIN_LENGTH}~${USERNAME_MAX_LENGTH}자로 입력해주세요.`,
    });
  }

  const snap = await getAdminDb().collection("usernames").doc(username).get();
  if (snap.exists) {
    return NextResponse.json({ available: false, reason: "이미 사용 중인 아이디입니다." });
  }
  return NextResponse.json({ available: true });
}
