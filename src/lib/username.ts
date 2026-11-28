// 12.18단계: 아이디/비밀번호 로그인. 실제로는 Firebase Auth의 이메일/비밀번호 인증을 그대로
// 쓰되, 사용자에게는 "아이디"로만 보이게 감싼다 — 가입 시 `${아이디}@mal-moon.local` 형태의
// 합성 이메일로 Firebase Auth 계정을 만든다. 이 변환 규칙을 클라이언트(가입/로그인 폼)와
// 서버(check-username/signup-username API)가 똑같이 계산해야 해서 Admin SDK 의존성이 없는
// 이 파일로 분리했다(user.ts의 Track/TRACK_LABELS와 동일한 "공용 상수" 패턴).
//
// mal-moon.local은 실제로 존재하지 않는 도메인이다 — 이메일 발송 기능(비밀번호 재설정 등)이
// 이 합성 이메일로는 동작하지 않는다는 뜻. 아이디로 가입한 유저는 비밀번호를 분실하면 현재
// 스스로 재설정할 방법이 없다 — 알려진 한계로 CLAUDE.md에 남기고, 필요해지면 "본인 확인 후
// 관리자가 비밀번호 재설정" 같은 별도 절차를 다음에 추가한다.
export const USERNAME_MIN_LENGTH = 4;
export const USERNAME_MAX_LENGTH = 20;
export const USERNAME_REGEX = /^[a-z0-9]{4,20}$/;
export const SYNTHETIC_EMAIL_DOMAIN = "mal-moon.local";

export function isValidUsernameFormat(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

export function usernameToSyntheticEmail(username: string): string {
  return `${username}@${SYNTHETIC_EMAIL_DOMAIN}`;
}
