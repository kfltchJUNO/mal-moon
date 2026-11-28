"use client";

import { useEffect, useRef, useState } from "react";
import type Phaser from "phaser";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import { QUICK_BATTLE_TIME_LIMIT_MS } from "@/lib/quickBattle";
import { spawnIndexFromMonsterId } from "@/lib/spawnRules";
import type { MonsterConfig } from "@/game/entities/Monster";
import type { VocabItem } from "@/types/vocab";
import type { JamoTier } from "@/types/jamo";

// 오답/시간초과 시 몬스터 반격을 몇 번까지 버틸 수 있는지 — 실제 캐릭터 HP 스탯과 별개로,
// "가벼운 오버레이" 취지에 맞춰 이 미니게임 안에서만 쓰는 단순한 목숨 개념으로 둠.
const MISSES_ALLOWED = 3;
const NEXT_ROUND_DELAY_MS = 700;
const CANCEL_CLOSE_DELAY_MS = 1500;

interface QuickBattlePanelProps {
  gameInstance: Phaser.Game;
  monsterConfig: MonsterConfig;
  queue: VocabItem[];
  onClose: () => void;
}

interface QuickBattleAnswerResult {
  correct: boolean; // 서버가 다시 채점한 정답 여부 — 화면 처리도 이 값을 따른다
  damage: number;
  comboCount: number;
  dropResult: { jamo: string; tier: JamoTier } | null;
}

function pickChoices(item: VocabItem): string[] {
  const distractors = item.choices.filter((c) => c !== item.answer);
  const shuffled = [...distractors].sort(() => Math.random() - 0.5).slice(0, 2);
  return [item.answer, ...shuffled].sort(() => Math.random() - 0.5);
}

function pickRandomItem(queue: VocabItem[]): VocabItem {
  return queue[Math.floor(Math.random() * queue.length)];
}

export default function QuickBattlePanel({ gameInstance, monsterConfig, queue, onClose }: QuickBattlePanelProps) {
  const [monsterHp, setMonsterHp] = useState(monsterConfig.maxHp);
  const [missesLeft, setMissesLeft] = useState(MISSES_ALLOWED);
  const [combo, setCombo] = useState(0);
  const [currentItem, setCurrentItem] = useState<VocabItem>(() => pickRandomItem(queue));
  const [choices, setChoices] = useState<string[]>(() => pickChoices(currentItem));
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roundStartedAt = useRef(Date.now());
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endedRef = useRef(false);

  function nextRound() {
    const item = pickRandomItem(queue);
    setCurrentItem(item);
    setChoices(pickChoices(item));
    roundStartedAt.current = Date.now();
  }

  // "cancelled": 서버가 답변을 거부한 경우(리스폰 전 몬스터, 너무 빠른 요청 등) — 승패 없이 닫는다.
  function endBattle(outcome: "win" | "lose" | "cancelled") {
    if (endedRef.current) return;
    endedRef.current = true;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    gameInstance.events.emit("battle-ended", { outcome, monsterId: monsterConfig.id });
    onClose();
  }

  async function handleAnswer(choice: string | null) {
    if (busy || endedRef.current) return;
    // 정답을 일찍 맞혀도 이 라운드의 자동 시간초과 타이머(useEffect가 QUICK_BATTLE_TIME_LIMIT_MS 뒤로
    // 걸어둔 것)는 currentItem이 실제로 바뀌기 전까지(= nextRound가 NEXT_ROUND_DELAY_MS 뒤에 실행되기
    // 전까지) 계속 살아있었다 — 답변이 느릴수록 그 사이 간격이 좁아져서, 응답 처리 지연이 겹치면
    // 이미 답한 라운드에 대해 옛 타이머가 뒤늦게 발동해 "시간초과"를 한 번 더 처리하고 라운드를
    // 한 번 더 건너뛰게 만들었다(다음 문제가 순식간에 지나가며 의도치 않은 오답으로 이어지는 원인).
    // 답을 제출하는 즉시 그 라운드의 타이머를 여기서 직접 끊어 재발동을 원천 차단한다.
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setBusy(true);
    const responseTimeMs = Date.now() - roundStartedAt.current;
    // 정답 채점과 드랍 티어는 서버 몫 — 고른 답과 "어느 스폰 포인트와 싸우는지"만 보낸다.
    const spawnTarget = {
      mapId: (gameInstance.registry.get("currentMapId") as string | undefined) ?? "beginner-field",
      spawnIndex: spawnIndexFromMonsterId(monsterConfig.id),
    };

    const result = await postWithAuth<QuickBattleAnswerResult>("/api/quickBattle/answer", {
      itemId: currentItem.word,
      choice,
      responseTimeMs,
      ...spawnTarget,
    });

    if (!result.ok) {
      // busy를 풀지 않아 닫히기 전까지 추가 답변 요청을 막는다.
      setMessage(result.error);
      setTimeout(() => endBattle("cancelled"), CANCEL_CLOSE_DELAY_MS);
      return;
    }
    setBusy(false);

    if (result.data.correct) {
      playSfx("correct");
      setCombo(result.data.comboCount);
      const nextHp = Math.max(0, monsterHp - result.data.damage);
      setMonsterHp(nextHp);
      setMessage(`명중! -${result.data.damage}${result.data.dropResult ? ` · 자모 획득: ${result.data.dropResult.jamo}` : ""}`);
      if (nextHp <= 0) {
        // 15단계(도전 과제/도감): 이 답변이 몬스터를 쓰러뜨린 순간에만 알 수 있으므로(서버 데미지
        // 응답을 받은 지금에야 확정) 여기서 전용 엔드포인트를 별도 호출 — 결과(업적 알림)를 기다리지
        // 않고 전투 종료 흐름은 그대로 진행한다(도감/업적은 부가 기록이라 지연시킬 이유가 없음).
        void postWithAuth<{ monstersDefeatedCount: number; unlockedAchievements: { id: string; title: string }[] }>(
          "/api/monster/record-defeat",
          spawnTarget
        ).then((defeatResult) => {
          if (defeatResult.ok && defeatResult.data.unlockedAchievements.length > 0) {
            gameInstance.events.emit("user-summary-updated", {
              unlockedAchievements: defeatResult.data.unlockedAchievements,
            });
          }
        });
        setTimeout(() => endBattle("win"), NEXT_ROUND_DELAY_MS);
        return;
      }
    } else {
      playSfx("incorrect");
      setCombo(0);
      const nextMisses = missesLeft - 1;
      setMissesLeft(nextMisses);
      setMessage(choice === null ? "시간 초과! 몬스터의 반격" : "오답! 몬스터의 반격");
      if (nextMisses <= 0) {
        setTimeout(() => endBattle("lose"), NEXT_ROUND_DELAY_MS);
        return;
      }
    }

    setTimeout(nextRound, NEXT_ROUND_DELAY_MS);
  }

  // 라운드가 바뀔 때마다(최초 포함) 제한시간 타이머 재설정
  useEffect(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => handleAnswer(null), QUICK_BATTLE_TIME_LIMIT_MS);
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem]);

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
    width: 480,
    background: "#14100f",
    border: "2px solid #c084fc",
    borderRadius: 10,
    padding: 20,
    color: "#ffffff",
    textAlign: "center",
  };

  const hpBarOuter: React.CSSProperties = {
    width: "100%",
    height: 14,
    background: "#333",
    borderRadius: 7,
    overflow: "hidden",
    margin: "8px 0 16px",
  };

  const hpBarInner: React.CSSProperties = {
    width: `${Math.max(0, (monsterHp / monsterConfig.maxHp) * 100)}%`,
    height: "100%",
    background: "#ff4444",
    transition: "width 150ms ease-out",
  };

  return (
    <div style={backdropStyle}>
      {/* 정답 후보가 화면에서 살짝 스쳐 지나가는 느낌을 주는 최소한의 CSS 애니메이션 */}
      <style>{`
        @keyframes quickBattleDrift {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-6px); }
        }
      `}</style>
      <div style={panelStyle}>
        <h3 style={{ marginTop: 0 }}>일필휘지전!</h3>
        <p style={{ fontSize: 12, color: "#cccccc" }}>
          목숨 {missesLeft} · 콤보 x{combo}
        </p>
        <p style={{ fontSize: 13, color: "#ffe066", marginBottom: 4 }}>{monsterConfig.name ?? "몬스터"}</p>
        <div style={hpBarOuter}>
          <div style={hpBarInner} />
        </div>
        <p style={{ fontSize: 18, marginBottom: 16 }}>{currentItem.exampleSentence}</p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          {choices.map((choice, i) => (
            <button
              key={choice}
              disabled={busy}
              onClick={() => handleAnswer(choice)}
              style={{
                padding: "10px 16px",
                fontSize: 16,
                background: "#2a3b2e",
                border: "1px solid #4da6ff",
                borderRadius: 6,
                color: "#ffffff",
                cursor: busy ? "default" : "pointer",
                animation: "quickBattleDrift 1.4s ease-in-out infinite",
                animationDelay: `${i * 0.2}s`,
              }}
            >
              {choice}
            </button>
          ))}
        </div>
        {message && <p style={{ marginTop: 14, color: "#ffe066" }}>{message}</p>}
      </div>
    </div>
  );
}
