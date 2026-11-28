"use client";

import { useEffect, useState } from "react";
import type { NpcDialoguePayload } from "@/types/dialogue";
import { characterAssetUrl, resolveCharacterTextureKey } from "@/lib/characterLayers";
import { PAPER_LAYER, VIGNETTE_LAYER } from "@/lib/paperTheme";
import { playAudioUrl } from "@/lib/sfx";

interface DialoguePanelProps {
  dialogue: NpcDialoguePayload;
  onClose: () => void;
  // 18단계(NPC 대사 음성 업로드): play/page.tsx가 npcVoiceLines 컬렉션을 한 번에 조회해 만든
  // npcId → 줄 번호별 오디오 URL 배열 맵. wordChallenges.pronunciationAudioUrl(12.7단계)과 달리
  // 대사 텍스트가 Firestore가 아니라 코드에 있어서, 이 맵은 API 응답이 아니라 별도 클라이언트
  // 조회로 얻어온다(HallOfFamePanel의 leaderboardStats 직접 조회와 동일 패턴).
  npcVoiceMap?: Record<string, (string | null)[]>;
}

function toCssColor(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export default function DialoguePanel({ dialogue, onClose, npcVoiceMap }: DialoguePanelProps) {
  const [lineIndex, setLineIndex] = useState(0);
  const isLastLine = lineIndex >= dialogue.lines.length - 1;
  // voiceLineOffset은 lines[0]이 카탈로그의 몇 번째 줄인지를 나타낸다(기본 0) — 자모비 랜덤
  // 인사말처럼 lines가 카탈로그 전체가 아니라 뽑힌 한 줄만 담고 있는 경우에만 필요하다.
  const catalogLineIndex = (dialogue.voiceLineOffset ?? 0) + lineIndex;
  const voiceUrl = dialogue.npcId ? npcVoiceMap?.[dialogue.npcId]?.[catalogLineIndex] : undefined;

  function advance() {
    if (isLastLine) {
      onClose();
    } else {
      setLineIndex((i) => i + 1);
    }
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Space") {
        e.preventDefault();
        advance();
      } else if (e.code === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineIndex, dialogue.lines.length]);

  const frameStyle: React.CSSProperties = {
    position: "fixed",
    left: "50%",
    bottom: 20,
    transform: "translateX(-50%)",
    width: "min(920px, 92vw)",
    height: "48vh",
    zIndex: 25,
    padding: 10,
    borderRadius: 18,
    background: "linear-gradient(160deg, #6b4423, #4a2e18 40%, #3a2211 70%, #2b180b 100%)",
    boxShadow: "0 10px 34px rgba(0,0,0,0.6), inset 0 0 0 2px rgba(0,0,0,0.35)",
    cursor: "pointer",
  };

  // 두루마리처럼 살짝 말린 느낌을 주는 비대칭 모서리 반경
  const paperStyle: React.CSSProperties = {
    position: "relative",
    width: "100%",
    height: "100%",
    borderRadius: "10px 26px 14px 30px / 14px 10px 30px 16px",
    background: `${PAPER_LAYER}`,
    boxShadow: `inset 0 0 42px rgba(90,60,25,0.35), inset 0 0 4px rgba(255,255,255,0.5)`,
    display: "flex",
    alignItems: "stretch",
    gap: 16,
    padding: "20px 26px",
    overflow: "hidden",
  };

  const vignetteOverlayStyle: React.CSSProperties = {
    position: "absolute",
    inset: 0,
    borderRadius: "inherit",
    background: VIGNETTE_LAYER,
    pointerEvents: "none",
  };

  const npcPortraitWrapStyle: React.CSSProperties = {
    flex: "0 0 130px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  };

  const npcCircleStyle: React.CSSProperties = {
    width: 110,
    height: 110,
    borderRadius: "50%",
    background: toCssColor(dialogue.color ?? 0xc9a86a),
    border: "4px solid rgba(58,34,17,0.55)",
    boxShadow: "0 4px 10px rgba(0,0,0,0.35), inset 0 0 14px rgba(255,255,255,0.25)",
  };

  const npcLabelStyle: React.CSSProperties = {
    fontSize: 13,
    fontWeight: 700,
    color: "#3a2416",
    textAlign: "center",
  };

  const textAreaStyle: React.CSSProperties = {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    minWidth: 0,
    zIndex: 1,
  };

  const lineTextStyle: React.CSSProperties = {
    fontSize: 18,
    lineHeight: 1.6,
    color: "#2b1c10",
    whiteSpace: "pre-wrap",
  };

  const hintStyle: React.CSSProperties = {
    alignSelf: "flex-end",
    fontSize: 12,
    color: "#6b4a28",
  };

  const playerPortraitWrapStyle: React.CSSProperties = {
    flex: "0 0 130px",
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
  };

  return (
    <div style={frameStyle} onClick={advance} role="button" tabIndex={0} aria-label="다음 대사">
      <div style={paperStyle}>
        <div style={vignetteOverlayStyle} />
        <div style={npcPortraitWrapStyle}>
          {dialogue.portraitSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={dialogue.portraitSrc} alt={dialogue.label} style={{ width: 110, height: 110, objectFit: "contain" }} />
          ) : (
            <div style={npcCircleStyle} />
          )}
          <div style={npcLabelStyle}>{dialogue.label}</div>
        </div>

        <div style={textAreaStyle}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <div style={{ ...lineTextStyle, flex: 1 }}>{dialogue.lines[lineIndex]}</div>
            {voiceUrl && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  playAudioUrl(voiceUrl);
                }}
                style={{
                  flexShrink: 0,
                  fontSize: 13,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid #6b4a28",
                  background: "rgba(255,255,255,0.35)",
                  color: "#2b1c10",
                  cursor: "pointer",
                }}
                aria-label="발음 듣기"
              >
                🔊
              </button>
            )}
          </div>
          <div style={hintStyle}>
            {dialogue.lines.length > 1 ? `${lineIndex + 1} / ${dialogue.lines.length} — ` : ""}
            스페이스·클릭으로 {isLastLine ? "닫기 ✕" : "계속 ▶"}
          </div>
        </div>

        <div style={playerPortraitWrapStyle}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={characterAssetUrl(
              resolveCharacterTextureKey(
                dialogue.playerAppearance.gender,
                dialogue.playerAppearance.hairStyle,
                dialogue.playerAppearance.eyeShape,
                dialogue.playerOutfitTier ?? 1
              )
            )}
            alt=""
            style={{ height: 130, imageRendering: "pixelated" }}
          />
        </div>
      </div>
    </div>
  );
}
