"use client";

import { useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import type { Traits } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";

interface StatsPanelProps {
  trackProgress: TrackProgressDoc;
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
}

const TRAIT_LABELS: Record<keyof Traits, string> = {
  luck: "행운 (크리티컬 확률)",
  speed: "속도 (제한시간)",
  focus: "집중 (방어 경감)",
  vitality: "활력 (최대 체력)",
};

export default function StatsPanel({ trackProgress, onTrackProgressChange }: StatsPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function allocate(trait: keyof Traits) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<Partial<TrackProgressDoc>>("/api/character/allocate-trait", { trait });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onTrackProgressChange(result.data);
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>스탯 및 특성</h3>
      <p>
        Lv.{trackProgress.level} · EXP {trackProgress.exp} · 골드 {trackProgress.gold}
      </p>
      <p>전투력 {trackProgress.combatPower}</p>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      <h4>기본 스탯</h4>
      <p>
        공격력 {trackProgress.baseStats.attack} · 방어력 {trackProgress.baseStats.defense} · 체력{" "}
        {trackProgress.baseStats.maxHp} · 마나 {trackProgress.baseStats.maxMp}
      </p>

      <h4>특성 (포인트 {trackProgress.traitPoints})</h4>
      {(Object.keys(TRAIT_LABELS) as (keyof Traits)[]).map((trait) => (
        <div
          key={trait}
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}
        >
          <span>
            {TRAIT_LABELS[trait]}: {trackProgress.traits[trait]}
          </span>
          <button
            disabled={busy || trackProgress.traitPoints <= 0}
            onClick={() => allocate(trait)}
            style={{ opacity: busy || trackProgress.traitPoints <= 0 ? 0.4 : 1 }}
          >
            +
          </button>
        </div>
      ))}
    </div>
  );
}
