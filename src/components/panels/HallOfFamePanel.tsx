"use client";

import { useEffect, useState } from "react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { LEADERBOARD_CATEGORIES, type LeaderboardCategory, type LeaderboardStatsDoc } from "@/types/leaderboard";

const TOP_N = 3;

interface HallOfFamePanelProps {
  onClose: () => void;
}

type CategoryResults = Record<LeaderboardCategory, LeaderboardStatsDoc[]>;

export default function HallOfFamePanel({ onClose }: HallOfFamePanelProps) {
  const [results, setResults] = useState<CategoryResults | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const entries = await Promise.all(
          LEADERBOARD_CATEGORIES.map(async ({ key }) => {
            const snap = await getDocs(query(collection(db, "leaderboardStats"), orderBy(key, "desc"), limit(TOP_N)));
            return [key, snap.docs.map((d) => d.data() as LeaderboardStatsDoc)] as const;
          })
        );
        if (cancelled) return;
        setResults(Object.fromEntries(entries) as CategoryResults);
      } catch (err) {
        console.error("[hallOfFame] 조회 실패", err);
        if (!cancelled) setError("명예의 전당을 불러오지 못했습니다.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const backdropStyle: React.CSSProperties = {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.6)",
    zIndex: 30,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  };

  const panelStyle: React.CSSProperties = {
    width: 560,
    background: "#14100f",
    border: "2px solid #fbbf24",
    borderRadius: 10,
    padding: 24,
    color: "#ffffff",
  };

  const columnStyle: React.CSSProperties = {
    flex: 1,
    border: "1px solid #333",
    borderRadius: 8,
    padding: 12,
  };

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0, textAlign: "center", color: "#fbbf24" }}>명예의 전당</h3>
        {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
        {!results && !error && <p style={{ textAlign: "center" }}>불러오는 중...</p>}
        {results && (
          <div style={{ display: "flex", gap: 12 }}>
            {LEADERBOARD_CATEGORIES.map(({ key, label }) => (
              <div key={key} style={columnStyle}>
                <h4 style={{ marginTop: 0, textAlign: "center" }}>{label}</h4>
                {results[key].length === 0 && (
                  <p style={{ fontSize: 12, color: "#666", textAlign: "center" }}>아직 기록이 없습니다.</p>
                )}
                <ol style={{ paddingLeft: 20, margin: 0 }}>
                  {results[key].map((entry, i) => (
                    <li key={`${entry.nickname}${entry.discriminator}${i}`} style={{ marginBottom: 6, fontSize: 13 }}>
                      <span style={{ color: "#ffe066" }}>
                        {entry.nickname}#{entry.discriminator}
                      </span>{" "}
                      — {entry[key]}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
        <div style={{ textAlign: "center", marginTop: 16 }}>
          <button
            onClick={onClose}
            style={{
              padding: "8px 20px",
              background: "#2a1e3a",
              border: "1px solid #c084fc",
              borderRadius: 6,
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
