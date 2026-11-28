"use client";

import { useEffect, useRef, useState } from "react";
import { findCosmetic, type EquippedCosmetics } from "@/lib/cosmetics";

// 23단계(인증샷 공간): 첫마을 포토존에서 여는 기념사진. 확대/미니맵이 섞인 게임 화면을 찍는 대신,
// 캐릭터 완성 그림 + 착용 중인 펫/오라 + 성취(레벨·칭호·완성 단어·처치 몬스터·업적)를 깔끔한 카드로
// 직접 그려 PNG로 저장한다. 서버에 올리지 않고 이 기기에만 저장(학생 데이터를 서버에 쌓지 않음).
export interface PhotoBoothInfo {
  nickname: string;
  level: number;
  characterImageUrl: string;
  titleName: string | null;
  wordsCreated: number;
  monstersDefeated: number;
  achievementsUnlocked: number;
  equippedCosmetics: EquippedCosmetics;
}

interface PhotoBoothPanelProps {
  info: PhotoBoothInfo;
  onClose: () => void;
}

type BackgroundId = "hanji" | "blossom" | "moonlight";

const BACKGROUNDS: { id: BackgroundId; label: string; top: string; bottom: string; text: string; sub: string }[] = [
  { id: "hanji", label: "한지", top: "#f3e3c3", bottom: "#d9c08f", text: "#2b1c10", sub: "#6b4a28" },
  { id: "blossom", label: "벚꽃", top: "#ffe4ef", bottom: "#f5b8cf", text: "#4a1d32", sub: "#8a3a5f" },
  { id: "moonlight", label: "달빛", top: "#1c2547", bottom: "#3b4a7a", text: "#f4f1ff", sub: "#c7d2fe" },
];

const CARD_WIDTH = 720;
const CARD_HEIGHT = 900;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function todayLabel(): string {
  const now = new Date();
  return `${now.getFullYear()}. ${now.getMonth() + 1}. ${now.getDate()}.`;
}

function drawFitted(ctx: CanvasRenderingContext2D, image: HTMLImageElement, centerX: number, bottomY: number, height: number, flip = false) {
  const width = (image.width / image.height) * height;
  ctx.save();
  if (flip) {
    ctx.translate(centerX, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(image, -width / 2, bottomY - height, width, height);
  } else {
    ctx.drawImage(image, centerX - width / 2, bottomY - height, width, height);
  }
  ctx.restore();
}

async function drawCard(canvas: HTMLCanvasElement, info: PhotoBoothInfo, backgroundId: BackgroundId) {
  const bg = BACKGROUNDS.find((b) => b.id === backgroundId)!;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  await document.fonts?.ready;
  const font = (size: number, weight = 400) => `${weight} ${size}px Pretendard, sans-serif`;

  const petDef = info.equippedCosmetics.pet ? findCosmetic(info.equippedCosmetics.pet) : undefined;
  const auraDef = info.equippedCosmetics.aura ? findCosmetic(info.equippedCosmetics.aura) : undefined;
  const [character, pet] = await Promise.all([
    loadImage(info.characterImageUrl),
    petDef?.textureUrl ? loadImage(petDef.textureUrl) : Promise.resolve(null),
  ]);

  // 배경 + 액자 테두리
  const gradient = ctx.createLinearGradient(0, 0, 0, CARD_HEIGHT);
  gradient.addColorStop(0, bg.top);
  gradient.addColorStop(1, bg.bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.strokeStyle = "#4a2e18";
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, CARD_WIDTH - 18, CARD_HEIGHT - 18);
  ctx.strokeStyle = "rgba(255,255,255,0.45)";
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, CARD_WIDTH - 60, CARD_HEIGHT - 60);

  ctx.textAlign = "center";
  ctx.fillStyle = bg.sub;
  ctx.font = font(22, 700);
  ctx.fillText("말문 기념사진", CARD_WIDTH / 2, 80);
  ctx.font = font(18);
  ctx.fillText(todayLabel(), CARD_WIDTH / 2, 110);

  // 발밑 그림자/오라 → 캐릭터 → 펫
  const groundY = 560;
  const auraColor = auraDef?.color;
  const glow = ctx.createRadialGradient(CARD_WIDTH / 2, groundY, 0, CARD_WIDTH / 2, groundY, 170);
  if (auraColor !== undefined) {
    const r = (auraColor >> 16) & 0xff;
    const g = (auraColor >> 8) & 0xff;
    const b = auraColor & 0xff;
    glow.addColorStop(0, `rgba(${r},${g},${b},0.85)`);
    glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
  } else {
    glow.addColorStop(0, "rgba(0,0,0,0.28)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
  }
  ctx.save();
  ctx.translate(CARD_WIDTH / 2, groundY);
  ctx.scale(1, 0.3);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 170, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (character) drawFitted(ctx, character, CARD_WIDTH / 2, groundY + 10, 380);
  if (pet) drawFitted(ctx, pet, CARD_WIDTH / 2 - 190, groundY + 6, 110, true);

  // 성취
  ctx.fillStyle = bg.text;
  ctx.font = font(40, 700);
  ctx.fillText(info.nickname, CARD_WIDTH / 2, 650);
  ctx.font = font(24, 700);
  ctx.fillStyle = bg.sub;
  ctx.fillText(info.titleName ? `Lv.${info.level} · ${info.titleName}` : `Lv.${info.level}`, CARD_WIDTH / 2, 690);

  const stats = [
    { label: "완성한 단어", value: info.wordsCreated },
    { label: "물리친 몬스터", value: info.monstersDefeated },
    { label: "달성한 업적", value: info.achievementsUnlocked },
  ];
  stats.forEach((stat, i) => {
    const x = CARD_WIDTH / 2 + (i - 1) * 200;
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.roundRect(x - 85, 725, 170, 90, 14);
    ctx.fill();
    ctx.fillStyle = bg.text;
    ctx.font = font(34, 700);
    ctx.fillText(String(stat.value), x, 772);
    ctx.font = font(17);
    ctx.fillStyle = bg.sub;
    ctx.fillText(stat.label, x, 800);
  });

  ctx.font = font(16);
  ctx.fillStyle = bg.sub;
  ctx.fillText("사라진 단어를 찾아 떠나는 여행 · 말문", CARD_WIDTH / 2, 855);
}

export default function PhotoBoothPanel({ info, onClose }: PhotoBoothPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [backgroundId, setBackgroundId] = useState<BackgroundId>("hanji");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setReady(false);
    void drawCard(canvas, info, backgroundId).then(() => setReady(true));
  }, [info, backgroundId]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function handleSave() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    const date = new Date();
    link.download = `malmoon-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <strong style={{ fontSize: 16 }}>📷 포토존 기념사진</strong>
          <button style={buttonStyle} onClick={onClose}>
            닫기 ✕
          </button>
        </div>
        <canvas
          ref={canvasRef}
          width={CARD_WIDTH}
          height={CARD_HEIGHT}
          style={{ width: "100%", maxHeight: "62vh", objectFit: "contain", borderRadius: 8, background: "#222" }}
        />
        <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13 }}>배경</span>
          {BACKGROUNDS.map((bg) => (
            <button
              key={bg.id}
              style={{ ...buttonStyle, borderColor: backgroundId === bg.id ? "#4da6ff" : "#555", background: backgroundId === bg.id ? "#2a3b2e" : "#1c2b20" }}
              onClick={() => setBackgroundId(bg.id)}
            >
              {bg.label}
            </button>
          ))}
          <button style={{ ...buttonStyle, marginLeft: "auto", background: "#2f5d2a" }} disabled={!ready} onClick={handleSave}>
            사진 저장 (PNG)
          </button>
        </div>
        <p style={{ fontSize: 11, color: "#aaaaaa", margin: "8px 0 0" }}>
          사진은 이 기기에만 저장되고 서버에 올라가지 않아요. 방물장수의 펫/오라를 착용하면 사진에도 나와요.
        </p>
      </div>
    </div>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 40,
  background: "rgba(0,0,0,0.6)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 12,
};

const panelStyle: React.CSSProperties = {
  width: "min(460px, 96vw)",
  background: "#0f1a12",
  border: "1px solid #4da6ff",
  borderRadius: 10,
  padding: 14,
  color: "#ffffff",
};

const buttonStyle: React.CSSProperties = {
  padding: "6px 12px",
  fontSize: 13,
  borderRadius: 6,
  border: "1px solid #555",
  background: "#1c2b20",
  color: "#ffffff",
  cursor: "pointer",
};
