"use client";

import { useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import { WEAPON_RARITY_VISUALS } from "@/lib/weaponVisuals";
import type { EquipmentDoc, InventoryItemDoc } from "@/types/equipment";
import type { EquippedItems } from "@/types/user";

export interface EquipResult {
  equippedItems: EquippedItems;
  combatPower: number;
  unequippedItemId: string | null;
}

interface InventoryPanelProps {
  inventory: Record<string, InventoryItemDoc>;
  equipmentCatalog: Record<string, EquipmentDoc>;
  onEquipResult: (result: EquipResult, newItemId: string | null) => void;
}

const RARITY_LABELS: Record<string, string> = { common: "일반", rare: "레어", epic: "에픽", legendary: "레전더리" };
const SLOT_LABELS: Record<string, string> = { weapon: "무기", armor: "방어구", accessory: "장신구", title: "칭호" };

export default function InventoryPanel({ inventory, equipmentCatalog, onEquipResult }: InventoryPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = Object.entries(inventory)
    .map(([itemId, inv]) => ({ itemId, inv, catalog: equipmentCatalog[itemId] }))
    .filter((x): x is { itemId: string; inv: InventoryItemDoc; catalog: EquipmentDoc } => !!x.catalog);

  const selected = selectedId ? items.find((x) => x.itemId === selectedId) ?? null : null;

  async function equip(itemId: string, slot: string) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<EquipResult>("/api/character/equip-item", { slot, itemId });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onEquipResult(result.data, itemId);
    playSfx("itemAcquired"); // 실제 "획득" 트리거는 상점/가챠(4단계+)가 생기면 그쪽으로 옮긴다
  }

  if (items.length === 0) {
    return (
      <div>
        <h3 style={{ marginTop: 0 }}>인벤토리</h3>
        <p style={{ color: "#cccccc" }}>보유한 아이템이 없습니다.</p>
      </div>
    );
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>인벤토리</h3>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
      <div style={{ display: "flex", gap: 12 }}>
        <ul style={{ listStyle: "none", padding: 0, margin: 0, flex: 1 }}>
          {items.map(({ itemId, inv, catalog }) => (
            <li key={itemId} style={{ marginBottom: 4 }}>
              <button
                onClick={() => setSelectedId(itemId)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  textAlign: "left",
                  padding: "6px 8px",
                  background: selectedId === itemId ? "#2a3b2e" : "transparent",
                  border: "1px solid #333",
                  borderRadius: 6,
                  color: "#ffffff",
                  cursor: "pointer",
                }}
              >
                {catalog.slot === "weapon" && (
                  <img
                    src={WEAPON_RARITY_VISUALS[catalog.rarity].iconUrl}
                    alt=""
                    style={{ width: 28, height: 28, objectFit: "contain", imageRendering: "pixelated", flexShrink: 0 }}
                  />
                )}
                <span>
                  {catalog.name} {inv.equipped ? "(착용중)" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <div style={{ flex: 1, border: "1px solid #333", borderRadius: 6, padding: 10 }}>
            {selected.catalog.slot === "weapon" && (
              <img
                src={WEAPON_RARITY_VISUALS[selected.catalog.rarity].iconUrl}
                alt=""
                style={{ width: 64, height: 64, objectFit: "contain", imageRendering: "pixelated", display: "block", marginBottom: 6 }}
              />
            )}
            <strong>{selected.catalog.name}</strong>
            <p style={{ fontSize: 12, color: "#cccccc" }}>
              슬롯: {SLOT_LABELS[selected.catalog.slot]} · 등급: {RARITY_LABELS[selected.catalog.rarity]}
              <br />
              {selected.catalog.statType} +{selected.catalog.statValue}
              <br />
              출처: 시딩 데이터
            </p>
            <button disabled={busy || selected.inv.equipped} onClick={() => equip(selected.itemId, selected.catalog.slot)}>
              {selected.inv.equipped ? "장착중" : "장착"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
