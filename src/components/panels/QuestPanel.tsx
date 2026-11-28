"use client";

import { useEffect, useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import type { DailyQuestStatus } from "@/lib/dailyQuests";
import type { TrackProgressDoc } from "@/types/trackProgress";

// 23단계(일일 퀘스트, Q): 오늘(KST)의 퀘스트 3개 진행도와 보상 받기. 진행도는 서버가 전투/단어 완성
// API 안에서 집계하므로, 패널을 열 때마다 서버에서 새로 읽는다.
interface QuestPanelProps {
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
}

export default function QuestPanel({ onTrackProgressChange }: QuestPanelProps) {
  const [quests, setQuests] = useState<DailyQuestStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null);

  useEffect(() => {
    void postWithAuth<{ quests: DailyQuestStatus[] }>("/api/quests/status", {}).then((result) => {
      if (result.ok) setQuests(result.data.quests);
      else setError(result.error);
    });
  }, []);

  async function handleClaim(questId: string) {
    setClaimingId(questId);
    const result = await postWithAuth<{ gold: number; quests: DailyQuestStatus[] }>("/api/quests/claim", { questId });
    setClaimingId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    playSfx("itemAcquired");
    setQuests(result.data.quests);
    onTrackProgressChange({ gold: result.data.gold });
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>오늘의 퀘스트</h3>
      <p style={{ fontSize: 12, color: "#cccccc", marginTop: 0 }}>매일 자정에 새로 시작돼요. 받은 골드는 첫마을 방물장수에게서 쓸 수 있어요.</p>
      {error && <p style={{ color: "#ff6b6b", fontSize: 13 }}>{error}</p>}
      {!quests && !error && <p>불러오는 중...</p>}
      {quests?.map((quest) => {
        const done = quest.progress >= quest.target;
        return (
          <div key={quest.id} style={{ border: "1px solid #2a3b2e", borderRadius: 8, padding: 10, marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 14 }}>{quest.title}</strong>
              <span style={{ fontSize: 12, color: "#ffe066" }}>🪙 {quest.rewardGold}</span>
            </div>
            <div style={{ height: 8, background: "#333", borderRadius: 4, margin: "8px 0", overflow: "hidden" }}>
              <div style={{ width: `${(quest.progress / quest.target) * 100}%`, height: "100%", background: done ? "#4ade80" : "#4da6ff" }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
              <span>
                {quest.progress} / {quest.target}
              </span>
              {quest.claimed ? (
                <span style={{ color: "#888888" }}>보상 받음 ✓</span>
              ) : (
                <button disabled={!done || claimingId === quest.id} onClick={() => handleClaim(quest.id)} style={{ fontSize: 12 }}>
                  {done ? "보상 받기" : "진행 중"}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
