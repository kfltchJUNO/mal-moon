"use client";

import { useEffect } from "react";
import { ACHIEVEMENT_ICON_EMOJI } from "@/types/achievement";

export interface AchievementToastItem {
  key: string; // 큐 아이템 고유 키(같은 업적이 여러 번 떠도 구분되도록 Date.now() 기반)
  title: string;
  iconKey?: string;
}

interface AchievementToastProps {
  queue: AchievementToastItem[];
  onDismiss: (key: string) => void;
}

const DISPLAY_DURATION_MS = 3500;

// 15단계(도전 과제): 업적 달성 알림 — flashAndShake(Phaser)와 같은 취지("짧게 튀었다 가라앉는"
// 연출)를 순수 CSS 애니메이션으로 재현했다. game.events("user-summary-updated")를 통해
// BattleScene/QuickBattlePanel 양쪽에서 공유하는 하나의 큐를 이 컴포넌트가 순서대로 소진한다 —
// 동시에 여러 개가 쌓여도 겹치지 않도록 한 번에 하나씩만(맨 앞) 보여준다.
export default function AchievementToast({ queue, onDismiss }: AchievementToastProps) {
  const current = queue[0] ?? null;

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => onDismiss(current.key), DISPLAY_DURATION_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key]);

  if (!current) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 70,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 40,
        pointerEvents: "none",
      }}
    >
      <style>{`
        @keyframes achievementToastPop {
          0% { transform: scale(0.8) translateY(-8px); opacity: 0; }
          15% { transform: scale(1.05) translateY(0); opacity: 1; }
          25% { transform: scale(1); }
          /* flashAndShake와 동일한 취지의 짧은 좌우 흔들림 */
          30% { transform: translateX(-4px); }
          35% { transform: translateX(4px); }
          40% { transform: translateX(-3px); }
          45% { transform: translateX(0); }
          90% { opacity: 1; }
          100% { opacity: 0; transform: translateY(-8px); }
        }
      `}</style>
      <div
        key={current.key}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 18px",
          borderRadius: 10,
          background: "linear-gradient(135deg, #2a3b2e, #1c2b20)",
          border: "1px solid #ffe066",
          boxShadow: "0 6px 18px rgba(0,0,0,0.5)",
          color: "#ffffff",
          animation: `achievementToastPop ${DISPLAY_DURATION_MS}ms ease-in-out forwards`,
        }}
      >
        <span style={{ fontSize: 26 }}>{ACHIEVEMENT_ICON_EMOJI[current.iconKey ?? ""] ?? "🏅"}</span>
        <div>
          <div style={{ fontSize: 11, color: "#ffe066" }}>업적 달성!</div>
          <div style={{ fontWeight: "bold" }}>{current.title}</div>
        </div>
      </div>
    </div>
  );
}
