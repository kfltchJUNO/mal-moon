// 12.3단계(대규모 확장 1단계): 관리자 전용 API route(학번 배정)에서 공용으로 쓰는 인증 헬퍼.
// 관리자가 정확히 1명뿐인 지금 단계에서는 Custom Claims(별도 부여 스크립트/수동 단계 필요)보다
// 이메일 허용목록 하드코딩이 더 간단하고, 나중에 관리자가 늘어나도 배열만 늘리면 됨 — 진짜
// 스케일이 필요해지면 그때 Custom Claims로 옮기면 된다(CLAUDE.md 결정사항 참고).
//
// 익명 인증만 있던 이 앱에 Google Sign-In(연합 로그인)을 관리자 전용으로 추가한 이유: 공유
// 비밀번호 등은 Firebase의 검증된 신원(이메일 소유권 증명)을 활용하지 못하고 유출 위험이 있다.
// Google 로그인은 Admin SDK verifyIdToken()이 이메일/이메일 인증 여부/로그인 제공자를 서버에서
// 암호학적으로 검증해주므로, 클라이언트가 보낸 이메일 문자열을 그대로 믿는 것보다 훨씬 안전하다.
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { ADMIN_EMAILS } from "@/lib/adminEmails";

export { ADMIN_EMAILS };

export class AdminAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// 인증 토큰이 없거나 유효하지 않으면 401, 유효하지만 관리자가 아니면 403을 던진다.
// 항상 서버(API route)에서 이 함수를 거쳐야 하고, 클라이언트 쪽 이메일 표시는 UX 안내일 뿐
// 보안 경계가 아니다 — CLAUDE.md "모든 재화/전투 판정은 서버에서 최종 검증" 원칙과 동일선상.
export async function requireAdmin(idToken: string | null): Promise<{ uid: string; email: string }> {
  if (!idToken) {
    throw new AdminAuthError("인증 토큰이 없습니다.", 401);
  }

  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    throw new AdminAuthError("유효하지 않은 토큰입니다.", 401);
  }

  const email = decoded.email;
  const isGoogleProvider = decoded.firebase?.sign_in_provider === "google.com";
  if (!email || !decoded.email_verified || !isGoogleProvider || !ADMIN_EMAILS.includes(email)) {
    throw new AdminAuthError("관리자 권한이 없습니다.", 403);
  }

  return { uid: decoded.uid, email };
}
