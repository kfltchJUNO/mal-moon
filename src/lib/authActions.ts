import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";

// 12.14단계: 익명 계정은 signOut() 즉시 그 uid로 되돌아올 방법이 없는(비밀번호도 이메일도 없음)
// 되돌릴 수 없는 데이터 손실이라, 정식 계정(구글/이메일)일 때만 실제 로그아웃한다 — 이전엔
// SettingsPanel.tsx 안에만 있던 로직을 계정 전환 버튼이 여러 화면(예: /characters)에도 필요해져
// 공용 헬퍼로 뺐다.
export async function signOutIfNotAnonymous(): Promise<void> {
  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    await signOut(auth);
  }
}
