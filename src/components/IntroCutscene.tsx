"use client";

import { useState } from "react";

interface Slide {
  narration: string;
}

// CLAUDE.md "오프닝 컷신" 확정 스크립트 그대로. 이미지 자산이 아직 없어 배경은 색상만 사용.
// [주인공]은 렌더링 시 실제 캐릭터 이름(다온/소리)으로 치환한다.
const SLIDES: Slide[] = [
  { narration: "오랜 옛날, 세상은 사람들의 다정한 이야기와 정겨운 인사가 가득한 따스한 곳이었습니다." },
  { narration: "그러나 사람들의 외면 속에 굳어버린 먹물은 까만 요괴가 되어, 세상의 빛나는 단어들을 하나둘 삼켜버리기 시작했지요." },
  { narration: "말문이 막혀버린 세상 속, 할머니의 슬픈 눈물은 [주인공]의 마음을 아프게 했습니다." },
  { narration: "바로 그때, 너의 눈동자 속에서 잊혀간 글자들의 작은 빛, '훈민의 눈'이 조용히 깨어났습니다." },
  { narration: "잃어버린 마음과 다정한 말을 되찾기 위해, [주인공], 너의 신비로운 첫 걸음이 이제 시작됩니다." },
];

interface IntroCutsceneProps {
  characterName: string;
  onClose: () => void;
}

export default function IntroCutscene({ characterName, onClose }: IntroCutsceneProps) {
  const [index, setIndex] = useState(0);
  const isLast = index === SLIDES.length - 1;
  const narration = SLIDES[index].narration.replaceAll("[주인공]", characterName);

  function next() {
    if (isLast) {
      onClose();
      return;
    }
    setIndex((i) => i + 1);
  }

  const backdropStyle: React.CSSProperties = {
    position: "fixed",
    inset: 0,
    background: "linear-gradient(#0a0f0b, #14100f)",
    zIndex: 40,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    color: "#ffffff",
    padding: 24,
  };

  return (
    <div style={backdropStyle}>
      <button
        onClick={onClose}
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          padding: "6px 14px",
          background: "rgba(0,0,0,0.4)",
          border: "1px solid #4da6ff",
          borderRadius: 6,
          color: "#ffffff",
          cursor: "pointer",
        }}
      >
        건너뛰기
      </button>

      <div style={{ maxWidth: 560, textAlign: "center" }}>
        <p style={{ fontSize: 18, lineHeight: 1.7 }}>{narration}</p>
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 32 }}>
        {SLIDES.map((_, i) => (
          <span
            key={i}
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: i === index ? "#ffe066" : "#444",
            }}
          />
        ))}
      </div>

      <button
        onClick={next}
        style={{
          marginTop: 24,
          padding: "10px 28px",
          background: "#2a1e3a",
          border: "1px solid #c084fc",
          borderRadius: 8,
          color: "#ffffff",
          fontSize: 16,
          cursor: "pointer",
        }}
      >
        {isLast ? "시작하기" : "다음"}
      </button>
    </div>
  );
}
