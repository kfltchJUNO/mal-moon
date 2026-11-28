"use client";

import { useEffect, useState } from "react";
import type Phaser from "phaser";
import type { Gender, HairStyle, EyeShape } from "@/types/character";
import { characterAssetUrl, resolveCharacterTextureKey } from "@/lib/characterLayers";

interface CharacterPortraitHudProps {
  gameInstance: Phaser.Game | null;
  gender: Gender;
  hairStyle: HairStyle;
  eyeShape: EyeShape;
  skinTone: number;
  hairColor: string;
  outfitTier: number;
  nickname: string;
  level: number;
}

// 12.18단계: /play 진입 중(마을/필드/전투 공통) 화면 좌측 하단에 상시 표시되는 캐릭터 초상.
// 얼굴만 잘라낸 전용 이미지 자산은 없다(모든 캐릭터 스프라이트가 전신 이미지) — 새 이미지
// 파이프라인을 만드는 대신, 프리셋별 완성형 전신 이미지(17단계, resolveCharacterTextureKey)를
// 크게 렌더링한 뒤 작은 원형 창(overflow:hidden)으로 얼굴 부분만 보이게 잘라내는 CSS 크롭
// 방식을 유지한다 — 새 아트 작업이 전혀 필요 없다.
const PORTRAIT_SIZE = 56;
const RENDER_HEIGHT = 220;
// 17단계(레이어링 시스템 완전 폐기) 이전엔 렌더 컨테이너에 별도 padTop(=RENDER_HEIGHT*0.35)이
// 있고 그 안에서 바디가 시작했다 — 지금은 완성형 이미지 하나가 컨테이너 전체를 그대로 채우므로
// 그 여백이 없다. 얼굴(눈) 중심의 세로 위치는 옛 레이어링 시스템에서 쓰던 EYE_CENTER_Y_RATIO
// (0.24 — 트리밍된 전신 이미지 기준 눈 중심까지의 비율)를 그대로 재사용한다: 이 완성형 이미지도
// 같은 인제스트 파이프라인(trim→resize→extend)으로 만들어진 같은 화풍(2~3등신 SD)의 전신
// 이미지라 비율이 크게 다르지 않을 것으로 보고 재사용했다 — 실제 크롭 결과는 브라우저에서
// 육안으로 확인.
const HEAD_CENTER_Y_RATIO = 0.24;
const HEAD_CENTER_Y = RENDER_HEIGHT * HEAD_CENTER_Y_RATIO;
const CROP_OFFSET_Y = HEAD_CENTER_Y - PORTRAIT_SIZE / 2;

export default function CharacterPortraitHud({
  gameInstance,
  gender,
  hairStyle,
  eyeShape,
  outfitTier,
  nickname,
  level,
}: CharacterPortraitHudProps) {
  // GamePanels(I/E/T/K/자모/설정)와 컷신/명예의전당/NPC대화/일필휘지전이 전부 이 registry 키
  // 하나로 "패널 열림"을 표시한다(Player.ts의 changedata 구독과 동일 패턴) — 그 값 하나만
  // 구독하면 어떤 오버레이가 열려도 자동으로 숨겨진다.
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!gameInstance) return;
    const sync = () => setHidden(Boolean(gameInstance.registry.get("uiPanelOpen")));
    sync();
    gameInstance.registry.events.on("changedata-uiPanelOpen", sync);
    return () => {
      gameInstance.registry.events.off("changedata-uiPanelOpen", sync);
    };
  }, [gameInstance]);

  if (hidden) return null;

  const containerStyle: React.CSSProperties = {
    position: "fixed",
    left: 16,
    bottom: 16,
    zIndex: 20,
    display: "flex",
    alignItems: "center",
    gap: 8,
    background: "rgba(0,0,0,0.45)",
    border: "1px solid #4da6ff",
    borderRadius: 999,
    padding: "6px 14px 6px 6px",
  };

  const portraitWindowStyle: React.CSSProperties = {
    width: PORTRAIT_SIZE,
    height: PORTRAIT_SIZE,
    borderRadius: "50%",
    overflow: "hidden",
    background: "#1c2b20",
    border: "1px solid #4da6ff",
    display: "flex",
    justifyContent: "center",
    flexShrink: 0,
  };

  const textureKey = resolveCharacterTextureKey(gender, hairStyle, eyeShape, outfitTier);

  return (
    <div style={containerStyle}>
      <div style={portraitWindowStyle}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={characterAssetUrl(textureKey)}
          alt=""
          style={{ height: RENDER_HEIGHT, marginTop: -CROP_OFFSET_Y, imageRendering: "pixelated" }}
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
        <span style={{ fontSize: 13, color: "#ffffff", fontWeight: 600 }}>{nickname}</span>
        <span style={{ fontSize: 11, color: "#7dd3fc" }}>Lv.{level}</span>
      </div>
    </div>
  );
}
