"use client";

import { useRouter } from "next/navigation";

// 18단계: 관리자 화면(/admin/roster, /admin/audio, /admin/report) 공통 — 우측 상단에 고정
// 배치되는 "게임으로 돌아가기" 버튼. 세 화면 모두 컨테이너가 minHeight:100vh + flexDirection:
// column인 in-flow 레이아웃이라, position:fixed로 두면 로그인 화면/로딩 화면/로그인된 화면 어느
// 분기에서 렌더링해도 항상 같은 자리에 뜬다 — 각 페이지의 return 분기마다 이 컴포넌트 하나만
// 넣으면 된다(반복되는 버튼 3벌을 각 파일에 복사하지 않도록 공용 컴포넌트로 분리).
export default function AdminBackToGameButton() {
  const router = useRouter();
  return (
    <button
      onClick={() => router.push("/play")}
      style={{
        position: "fixed",
        top: 16,
        right: 16,
        zIndex: 50,
        padding: "6px 14px",
        fontSize: 13,
        borderRadius: 6,
        border: "1px solid #666666",
        background: "#1c2b20",
        color: "#ffffff",
        cursor: "pointer",
      }}
    >
      ← 게임으로 돌아가기
    </button>
  );
}
