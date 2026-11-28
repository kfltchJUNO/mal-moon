"use client";

import { useEffect, useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import type { SkillDoc } from "@/types/skill";
import type { TrackProgressDoc } from "@/types/trackProgress";

interface SkillsPanelProps {
  trackProgress: TrackProgressDoc;
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
}

export default function SkillsPanel({ trackProgress, onTrackProgressChange }: SkillsPanelProps) {
  const [skills, setSkills] = useState<Record<string, SkillDoc>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (Object.keys(skills).length > 0) return;
    (async () => {
      try {
        const snap = await getDocs(collection(db, "skills"));
        const map: Record<string, SkillDoc> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as SkillDoc;
        });
        setSkills(map);
      } catch (err) {
        console.error("[skills] 목록 로드 실패", err);
      }
    })();
  }, [skills]);

  async function allocate(skillId: string) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<Partial<TrackProgressDoc>>("/api/character/allocate-skill", { skillId });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onTrackProgressChange(result.data);
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>스킬</h3>
      <p>스킬 포인트 {trackProgress.skillPoints}</p>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
      {Object.entries(skills).map(([skillId, def]) => {
        const rank = trackProgress.learnedSkills[skillId] ?? 0;
        const maxed = rank >= def.maxRank;
        return (
          <div key={skillId} style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>
                {def.name} ({rank}/{def.maxRank})
              </strong>
              <button
                disabled={busy || trackProgress.skillPoints <= 0 || maxed}
                onClick={() => allocate(skillId)}
                style={{ opacity: busy || trackProgress.skillPoints <= 0 || maxed ? 0.4 : 1 }}
              >
                {maxed ? "MAX" : rank === 0 ? "습득" : "랭크업"}
              </button>
            </div>
            <p style={{ margin: "2px 0", color: "#cccccc", fontSize: 12 }}>{def.description}</p>
          </div>
        );
      })}
    </div>
  );
}
