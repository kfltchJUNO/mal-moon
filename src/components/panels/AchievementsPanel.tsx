"use client";

import { ACHIEVEMENT_ICON_EMOJI, type AchievementDoc, type UnlockedAchievementDoc } from "@/types/achievement";

interface AchievementsPanelProps {
  achievements: Record<string, AchievementDoc>;
  unlockedAchievements: Record<string, UnlockedAchievementDoc>;
}

function formatUnlockedAt(unlockedAt: number): string {
  return new Date(unlockedAt).toLocaleDateString("ko-KR", { year: "numeric", month: "short", day: "numeric" });
}

// 15단계: 업적/미달성 정렬은 카탈로그 순서를 그대로 따르되, 달성한 것을 위로 올려서 성취감을
// 먼저 보여준다(미달성은 흐리게 표시해 "다음 목표"로 자연스럽게 읽히게).
export default function AchievementsPanel({ achievements, unlockedAchievements }: AchievementsPanelProps) {
  const entries = Object.entries(achievements).sort(([idA], [idB]) => {
    const aUnlocked = !!unlockedAchievements[idA];
    const bUnlocked = !!unlockedAchievements[idB];
    if (aUnlocked === bUnlocked) return 0;
    return aUnlocked ? -1 : 1;
  });
  const unlockedCount = entries.filter(([id]) => !!unlockedAchievements[id]).length;

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>
        업적{" "}
        <span style={{ fontSize: 13, color: "#cccccc", fontWeight: "normal" }}>
          ({unlockedCount}/{entries.length})
        </span>
      </h3>
      {entries.length === 0 && <p style={{ color: "#cccccc" }}>불러올 업적이 없습니다.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {entries.map(([id, achievement]) => {
          const unlocked = unlockedAchievements[id];
          return (
            <div
              key={id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 10px",
                border: `1px solid ${unlocked ? "#4ade80" : "#333"}`,
                borderRadius: 6,
                opacity: unlocked ? 1 : 0.5,
              }}
            >
              <span style={{ fontSize: 24 }}>{unlocked ? (ACHIEVEMENT_ICON_EMOJI[achievement.iconKey] ?? "🏅") : "❔"}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: "bold", color: unlocked ? "#4ade80" : "#ffffff" }}>{achievement.title}</div>
                <div style={{ fontSize: 12, color: "#cccccc" }}>{achievement.description}</div>
                {unlocked && (
                  <div style={{ fontSize: 11, color: "#888888", marginTop: 2 }}>
                    {formatUnlockedAt(unlocked.unlockedAt)} 달성
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
