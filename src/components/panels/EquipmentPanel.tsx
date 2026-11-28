"use client";

import { useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import { WEAPON_RARITY_VISUALS } from "@/lib/weaponVisuals";
import { EQUIPMENT_SLOTS, type EquipmentDoc, type EquipmentSlot, type InventoryItemDoc } from "@/types/equipment";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { EquipResult } from "./InventoryPanel";

interface EquipmentPanelProps {
  trackProgress: TrackProgressDoc;
  inventory: Record<string, InventoryItemDoc>;
  equipmentCatalog: Record<string, EquipmentDoc>;
  onEquipResult: (result: EquipResult, newItemId: string | null) => void;
}

const SLOT_LABELS: Record<EquipmentSlot, string> = { weapon: "무기", armor: "방어구", accessory: "장신구", title: "칭호" };

export default function EquipmentPanel({ trackProgress, inventory, equipmentCatalog, onEquipResult }: EquipmentPanelProps) {
  const [openSlot, setOpenSlot] = useState<EquipmentSlot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function equip(slot: EquipmentSlot, itemId: string | null) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<EquipResult>("/api/character/equip-item", { slot, itemId });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onEquipResult(result.data, itemId);
    if (itemId) playSfx("itemAcquired");
    setOpenSlot(null);
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>장비</h3>
      <p>전투력 {trackProgress.combatPower}</p>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      {EQUIPMENT_SLOTS.map((slot) => {
        const equippedId = trackProgress.equippedItems[slot];
        const equippedItem = equippedId ? equipmentCatalog[equippedId] : null;
        const candidates = Object.entries(inventory).filter(([, inv]) => inv.slot === slot);

        return (
          <div key={slot} style={{ marginBottom: 10, border: "1px solid #333", borderRadius: 6, padding: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {slot === "weapon" && equippedItem && (
                  <img
                    src={WEAPON_RARITY_VISUALS[equippedItem.rarity].iconUrl}
                    alt=""
                    style={{ width: 28, height: 28, objectFit: "contain", imageRendering: "pixelated" }}
                  />
                )}
                {SLOT_LABELS[slot]}: {equippedItem ? equippedItem.name : "(비어있음)"}
              </span>
              <button disabled={busy} onClick={() => setOpenSlot((prev) => (prev === slot ? null : slot))}>
                {openSlot === slot ? "닫기" : "변경"}
              </button>
            </div>
            {openSlot === slot && (
              <div style={{ marginTop: 6 }}>
                {equippedId && (
                  <button disabled={busy} onClick={() => equip(slot, null)} style={{ marginBottom: 4 }}>
                    해제
                  </button>
                )}
                {candidates.length === 0 && (
                  <p style={{ color: "#888", fontSize: 12 }}>보유한 {SLOT_LABELS[slot]}가 없습니다.</p>
                )}
                {candidates.map(([itemId]) => {
                  const catalog = equipmentCatalog[itemId];
                  if (!catalog) return null;
                  return (
                    <button
                      key={itemId}
                      disabled={busy || itemId === equippedId}
                      onClick={() => equip(slot, itemId)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        width: "100%",
                        textAlign: "left",
                        marginBottom: 4,
                      }}
                    >
                      {slot === "weapon" && (
                        <img
                          src={WEAPON_RARITY_VISUALS[catalog.rarity].iconUrl}
                          alt=""
                          style={{ width: 20, height: 20, objectFit: "contain", imageRendering: "pixelated", flexShrink: 0 }}
                        />
                      )}
                      <span>
                        {catalog.name} ({catalog.statType} +{catalog.statValue}) {itemId === equippedId ? "- 착용중" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
