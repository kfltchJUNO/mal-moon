"use client";

import { useState } from "react";
import { MONSTER_BESTIARY } from "@/lib/bestiary";
import { playAudioUrl } from "@/lib/sfx";
import type { WordChallengeDoc } from "@/types/jamo";

interface DefeatedMonsterDoc {
  name: string;
  firstDefeatedAt: number;
}

interface CollectionPanelProps {
  defeatedMonsters: Record<string, DefeatedMonsterDoc>;
  wordChallenges: Record<string, WordChallengeDoc>;
  completedWordChallengeIds: string[];
}

type SubTab = "monsters" | "words";

// 15단계(도감): 몬스터/단어 도감. 별도 실루엣 이미지 자산을 새로 만들지 않고, 미수집 몬스터는
// 같은 원본 이미지에 CSS filter(grayscale+어둡게+낮은 불투명도)를 씌워 "형체만 보이는" 느낌을
// 낸다 — 수집 동기 부여 목적은 달성하면서 신규 아트 제작 없이 기존 에셋만 재사용.
export default function CollectionPanel({ defeatedMonsters, wordChallenges, completedWordChallengeIds }: CollectionPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>("monsters");
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);

  const completedSet = new Set(completedWordChallengeIds);
  const completedEntries = Object.entries(wordChallenges).filter(([id]) => completedSet.has(id));
  const selectedWord = selectedWordId ? wordChallenges[selectedWordId] : null;

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>도감</h3>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button
          onClick={() => setSubTab("monsters")}
          style={{
            padding: "4px 10px",
            background: subTab === "monsters" ? "#2a3b2e" : "transparent",
            border: "1px solid #4da6ff",
            borderRadius: 6,
            color: "#fff",
            cursor: "pointer",
          }}
        >
          몬스터 ({Object.keys(defeatedMonsters).length}/{MONSTER_BESTIARY.length})
        </button>
        <button
          onClick={() => setSubTab("words")}
          style={{
            padding: "4px 10px",
            background: subTab === "words" ? "#2a3b2e" : "transparent",
            border: "1px solid #4da6ff",
            borderRadius: 6,
            color: "#fff",
            cursor: "pointer",
          }}
        >
          단어 ({completedEntries.length})
        </button>
      </div>

      {subTab === "monsters" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
          {MONSTER_BESTIARY.map((entry) => {
            const discovered = defeatedMonsters[entry.monsterType];
            return (
              <div
                key={entry.monsterType}
                style={{
                  border: `1px solid ${discovered ? "#4ade80" : "#333"}`,
                  borderRadius: 6,
                  padding: 8,
                  textAlign: "center",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/assets/monsters/${entry.monsterType}.png`}
                  alt={discovered ? entry.name : "미확인 몬스터"}
                  style={{
                    width: 56,
                    height: 56,
                    objectFit: "contain",
                    imageRendering: "pixelated",
                    filter: discovered ? "none" : "grayscale(1) brightness(0) opacity(0.35)",
                  }}
                />
                <div style={{ fontSize: 12, marginTop: 4, color: discovered ? "#4ade80" : "#666" }}>
                  {discovered ? entry.name : "???"}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === "words" && (
        <div style={{ display: "flex", gap: 12 }}>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, flex: 1 }}>
            {completedEntries.length === 0 && (
              <p style={{ color: "#cccccc", fontSize: 13 }}>아직 완성한 단어가 없습니다.</p>
            )}
            {completedEntries.map(([id, challenge]) => (
              <li key={id} style={{ marginBottom: 4 }}>
                <button
                  onClick={() => setSelectedWordId(id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "6px 8px",
                    background: selectedWordId === id ? "#2a3b2e" : "transparent",
                    border: "1px solid #333",
                    borderRadius: 6,
                    color: "#ffffff",
                    cursor: "pointer",
                  }}
                >
                  {challenge.targetWord}
                </button>
              </li>
            ))}
          </ul>
          {selectedWord && (
            <div style={{ flex: 1, border: "1px solid #4ade80", borderRadius: 6, padding: 10 }}>
              <strong style={{ color: "#4ade80" }}>{selectedWord.targetWord}</strong>
              <p style={{ fontSize: 13, marginTop: 10 }}>{selectedWord.definition}</p>
              <p style={{ fontSize: 12, color: "#cccccc", fontStyle: "italic" }}>
                &quot;{selectedWord.exampleSentence}&quot;
              </p>
              {selectedWord.pronunciationAudioUrl && (
                <button onClick={() => playAudioUrl(selectedWord.pronunciationAudioUrl!)}>🔊 발음 듣기</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
