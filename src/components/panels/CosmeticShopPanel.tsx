"use client";

import { useEffect, useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import { PAPER_LAYER } from "@/lib/paperTheme";
import {
  COSMETICS,
  COSMETIC_SLOT_LABELS,
  type CosmeticDef,
  type CosmeticSlot,
  type EquippedCosmetics,
} from "@/lib/cosmetics";
import type { TrackProgressDoc } from "@/types/trackProgress";

// 23단계(꾸미기 아이템): 첫마을 방물장수 가게. 골드로 펫/오라를 사고, 가진 것은 착용/해제한다.
// 가격과 소지 여부는 서버(/api/cosmetics/*)가 최종 판단 — 여기 보이는 버튼 상태는 안내용.
interface CosmeticShopPanelProps {
  trackProgress: TrackProgressDoc;
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
  onClose: () => void;
}

const SLOT_ORDER: CosmeticSlot[] = ["pet", "aura"];

function toCssColor(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

export default function CosmeticShopPanel({ trackProgress, onTrackProgressChange, onClose }: CosmeticShopPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleBuy(item: CosmeticDef) {
    setBusyId(item.id);
    const result = await postWithAuth<Pick<TrackProgressDoc, "gold" | "ownedCosmetics" | "equippedCosmetics">>(
      "/api/cosmetics/buy",
      { cosmeticId: item.id }
    );
    setBusyId(null);
    if (!result.ok) {
      setMessage({ text: result.error, isError: true });
      return;
    }
    playSfx("itemAcquired");
    onTrackProgressChange(result.data);
    setMessage({ text: `${item.name}을(를) 샀어요! 바로 착용했어요.`, isError: false });
  }

  async function handleEquip(slot: CosmeticSlot, cosmeticId: string | null) {
    setBusyId(cosmeticId ?? slot);
    const result = await postWithAuth<{ equippedCosmetics: EquippedCosmetics }>("/api/cosmetics/equip", { slot, cosmeticId });
    setBusyId(null);
    if (!result.ok) {
      setMessage({ text: result.error, isError: true });
      return;
    }
    onTrackProgressChange({ equippedCosmetics: result.data.equippedCosmetics });
    setMessage(null);
  }

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/npcs/npc_peddler.png" alt="" style={{ height: 56, objectFit: "contain" }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>방물장수</div>
            <div style={{ fontSize: 13, color: "#4a3420" }}>어서 오세요! 오늘은 좋은 물건이 들어왔답니다.</div>
          </div>
          <div style={{ fontWeight: 700, color: "#7a5a00" }}>🪙 {trackProgress.gold}</div>
          <button style={buttonStyle} onClick={onClose}>
            닫기 ✕
          </button>
        </div>
        <p style={{ fontSize: 12, color: "#6b4a28", marginTop: 0 }}>꾸미기 물건은 보기만 바뀌고 능력치에는 영향이 없어요.</p>

        {SLOT_ORDER.map((slot) => (
          <section key={slot} style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>{COSMETIC_SLOT_LABELS[slot]}</h3>
              {trackProgress.equippedCosmetics[slot] && (
                <button style={buttonStyle} disabled={busyId !== null} onClick={() => handleEquip(slot, null)}>
                  {COSMETIC_SLOT_LABELS[slot]} 해제
                </button>
              )}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
              {COSMETICS.filter((c) => c.slot === slot).map((item) => {
                const owned = trackProgress.ownedCosmetics.includes(item.id);
                const equipped = trackProgress.equippedCosmetics[slot] === item.id;
                return (
                  <div key={item.id} style={{ ...cardStyle, borderColor: equipped ? "#2f5d2a" : "rgba(74,46,24,0.35)" }}>
                    <div style={{ height: 52, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {item.textureUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.textureUrl} alt="" style={{ maxHeight: 48, maxWidth: 60, objectFit: "contain" }} />
                      ) : (
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: "50%",
                            background: `radial-gradient(circle, ${toCssColor(item.color ?? 0xffffff)} 0%, transparent 70%)`,
                          }}
                        />
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{item.name}</div>
                    <div style={{ fontSize: 11, color: "#6b4a28", minHeight: 28 }}>{item.description}</div>
                    {!owned && (
                      <button
                        style={{ ...buttonStyle, background: "#2f5d2a", color: "#fff" }}
                        disabled={busyId !== null || trackProgress.gold < item.price}
                        onClick={() => handleBuy(item)}
                      >
                        🪙 {item.price} 사기
                      </button>
                    )}
                    {owned && !equipped && (
                      <button style={buttonStyle} disabled={busyId !== null} onClick={() => handleEquip(slot, item.id)}>
                        착용하기
                      </button>
                    )}
                    {equipped && <div style={{ fontSize: 12, color: "#2f5d2a", fontWeight: 700 }}>착용 중 ✓</div>}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        {message && <p style={{ margin: 0, color: message.isError ? "#b42318" : "#2f5d2a" }}>{message.text}</p>}
      </div>
    </div>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 40,
  background: "rgba(0,0,0,0.5)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 12,
};

const panelStyle: React.CSSProperties = {
  width: "min(560px, 96vw)",
  maxHeight: "90vh",
  overflowY: "auto",
  borderRadius: 14,
  background: PAPER_LAYER,
  color: "#2b1c10",
  border: "6px solid #4a2e18",
  padding: 16,
  boxShadow: "0 10px 34px rgba(0,0,0,0.6)",
};

const cardStyle: React.CSSProperties = {
  border: "2px solid",
  borderRadius: 8,
  padding: 8,
  display: "flex",
  flexDirection: "column",
  gap: 4,
  background: "rgba(255,255,255,0.45)",
};

const buttonStyle: React.CSSProperties = {
  padding: "5px 10px",
  fontSize: 12,
  borderRadius: 6,
  border: "1px solid #4a2e18",
  background: "rgba(255,255,255,0.75)",
  color: "#2b1c10",
  cursor: "pointer",
};
