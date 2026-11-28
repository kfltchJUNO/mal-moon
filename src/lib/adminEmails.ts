// 관리자 이메일 화이트리스트 — 서버(src/lib/adminAuth.ts, Admin SDK로 verifyIdToken 후 검증)와
// 클라이언트(예: /characters 화면의 "관리자 페이지" 버튼 노출 여부 판단) 양쪽에서 같은 목록을
// 참조해야 해서 Admin SDK 의존성이 없는 이 파일로 분리했다 — adminAuth.ts는 firebaseAdmin.ts를
// import하므로, 클라이언트 컴포넌트에서 adminAuth.ts를 직접 import하면 서버 전용 코드가 클라이언트
// 번들에 딸려 들어가려 시도해 빌드가 깨질 수 있다.
//
// 클라이언트 쪽 사용은 어디까지나 UX(버튼 노출 여부)일 뿐 보안 경계가 아니다 — 실제 관리자 API
// 호출은 여전히 requireAdmin()이 서버에서 토큰을 암호학적으로 검증한다.
export const ADMIN_EMAILS = ["ot.helper7@gmail.com"];
