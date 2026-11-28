"use client";

import { useMemo, useState } from "react";
import { postWithAuth } from "@/lib/apiClient";
import { playAudioUrl, playSfx } from "@/lib/sfx";
import { decomposeWord } from "@/lib/hangul";
import { inheritedTierCandidates } from "@/lib/jamo";
import {
  TIER_COLORS,
  TIER_LABELS,
  TIER_ORDER,
  jamoInventoryDocId,
  type InkDropletDoc,
  type JamoInventoryDoc,
  type JamoTier,
  type WordChallengeDoc,
} from "@/types/jamo";
import type { Track } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { EquipmentRarity, EquipmentSlot } from "@/types/equipment";
import type { TierProgressSummary } from "@/types/wordChallengeReward";

// 16단계: 장비 등급 라벨 — InventoryPanel.tsx의 RARITY_LABELS와 동일한 한국어 표기로 맞춘다.
// 이 패널만을 위해 별도 상수로 두는 대신 공용화할 수도 있었지만, 이 패널이 장비 관련 다른
// 로직(장착 등)을 전혀 다루지 않아 굳이 import 경로를 늘리지 않았다.
const RARITY_LABELS: Record<EquipmentRarity, string> = {
  common: "일반",
  rare: "레어",
  epic: "에픽",
  legendary: "레전더리",
};

interface JamoStatePatch {
  jamoInventory?: Record<string, JamoInventoryDoc>;
  inkDroplets?: Record<string, InkDropletDoc>;
}

interface ConvertResult {
  jamoCount: number;
  dropletCount: number;
}

interface RefineResult {
  dropletCount: number;
  jamoCount: number;
  jamoDropped: { jamo: string; tier: JamoTier };
}

interface CompleteChallengeResult {
  level: number;
  exp: number;
  gold: number;
  leveledUp: boolean;
  combatPower: number;
  definition: string;
  exampleSentence: string;
  pronunciationAudioUrl: string | null;
  unlockedAchievements: { id: string; title: string }[];
  tierProgress: TierProgressSummary | null;
  equipmentReward: { itemId: string; name: string; rarity: EquipmentRarity; slot: EquipmentSlot } | null;
}

interface CompletedChallengeInfo {
  word: string;
  definition: string;
  exampleSentence: string;
  pronunciationAudioUrl: string | null;
  tierProgress: TierProgressSummary | null;
  equipmentReward: { itemId: string; name: string; rarity: EquipmentRarity; slot: EquipmentSlot } | null;
}

interface JamoPanelProps {
  // 12.19단계(API 전환): track은 계정 단위 필드라 여전히 users/{uid} 루트(UserDoc)에 있고,
  // completedWordChallengeIds 등 진행도는 trackProgress로 옮겨가서 두 값을 따로 받는다.
  track: Track;
  trackProgress: TrackProgressDoc;
  jamoInventory: Record<string, JamoInventoryDoc>;
  inkDroplets: Record<string, InkDropletDoc>;
  wordChallenges: Record<string, WordChallengeDoc>;
  onJamoStateChange: (patch: JamoStatePatch) => void;
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
  onAchievementsUnlocked: (list: { id: string; title: string }[]) => void;
  // 16단계(누적형 장비 보상): 티어 완성 누적으로 장비가 지급되면, 새로고침 없이 인벤토리
  // 패널에도 즉시 반영되도록 play/page.tsx의 inventory state를 갱신하는 콜백.
  onEquipmentGranted: (itemId: string, slot: EquipmentSlot) => void;
}

type SubTab = "inventory" | "challenges";

interface OwnedJamo {
  docId: string;
  tier: JamoTier;
  jamo: string;
  count: number;
}

export default function JamoPanel({
  track,
  trackProgress,
  jamoInventory,
  inkDroplets,
  wordChallenges,
  onJamoStateChange,
  onTrackProgressChange,
  onAchievementsUnlocked,
  onEquipmentGranted,
}: JamoPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>("inventory");
  const [selectedJamo, setSelectedJamo] = useState<OwnedJamo | null>(null);
  const [convertAmount, setConvertAmount] = useState(1);
  const [selectedChallengeId, setSelectedChallengeId] = useState<string | null>(null);
  const [filledCount, setFilledCount] = useState(0);
  const [completedInfo, setCompletedInfo] = useState<CompletedChallengeInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const owned: OwnedJamo[] = useMemo(
    () =>
      Object.entries(jamoInventory)
        .filter(([, doc]) => doc.count > 0)
        .map(([docId, doc]) => {
          const [tier, jamo] = docId.split("_") as [JamoTier, string];
          return { docId, tier, jamo, count: doc.count };
        })
        .sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier)),
    [jamoInventory]
  );

  // 대규모 확장 2단계: 먹물방울 목록만 track 기준으로 필터 — absoluteBeginner는 grayscale만,
  // 그 외(standard/writing)는 grayscale을 뺀 나머지(오늘과 동일한 4단계).
  const visibleTiers = useMemo(
    () =>
      track === "absoluteBeginner"
        ? TIER_ORDER.filter((tier) => tier === "grayscale")
        : TIER_ORDER.filter((tier) => tier !== "grayscale"),
    [track]
  );

  async function convert() {
    if (!selectedJamo) return;
    setBusy(true);
    setError(null);
    const result = await postWithAuth<ConvertResult>("/api/jamo/convert-to-droplet", {
      tier: selectedJamo.tier,
      jamo: selectedJamo.jamo,
      amount: convertAmount,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onJamoStateChange({
      jamoInventory: { [selectedJamo.docId]: { count: result.data.jamoCount } },
      inkDroplets: { [selectedJamo.tier]: { count: result.data.dropletCount } },
    });
    setSelectedJamo(null);
    setConvertAmount(1);
  }

  async function refine(tier: JamoTier) {
    setBusy(true);
    setError(null);
    const result = await postWithAuth<RefineResult>("/api/jamo/refine-droplet", { tier });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const droppedDocId = jamoInventoryDocId(result.data.jamoDropped.tier, result.data.jamoDropped.jamo);
    onJamoStateChange({
      inkDroplets: { [tier]: { count: result.data.dropletCount } },
      jamoInventory: { [droppedDocId]: { count: result.data.jamoCount } },
    });
    playSfx("itemAcquired");
  }

  const selectedChallenge = selectedChallengeId ? wordChallenges[selectedChallengeId] : null;
  const sequence = selectedChallenge ? decomposeWord(selectedChallenge.targetWord) : [];
  const nextNeeded = sequence[filledCount];
  // 16단계(자모 티어 상속): 이 챌린지 티어 이상(오름차순)만 사용 가능 — lib/jamo.ts와 동일 규칙.
  const challengeAllowedTiers = selectedChallenge ? inheritedTierCandidates(selectedChallenge.tier) : [];

  function selectChallenge(challengeId: string) {
    setSelectedChallengeId(challengeId);
    setFilledCount(0);
    setError(null);
    setCompletedInfo(null);
  }

  function clickJamoForChallenge(jamo: string) {
    if (jamo !== nextNeeded) return; // 정확한 순서가 아니면 무시
    setFilledCount((n) => n + 1);
  }

  async function completeChallenge() {
    if (!selectedChallengeId || !selectedChallenge) return;
    setBusy(true);
    setError(null);
    const result = await postWithAuth<CompleteChallengeResult>("/api/jamo/complete-challenge", {
      challengeId: selectedChallengeId,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    // 소모된 자모를 로컬 상태에서도 차감(정확한 값은 다음 로드 시 재동기화됨) — 16단계(자모
    // 티어 상속) 이후 서버가 challenge.tier부터 오름차순으로 소모하므로, 로컬 낙관적 갱신도
    // 같은 순서(inheritedTierCandidates)로 티어를 가려가며 차감해야 한다. 그냥 owned.find로
    // 자모 문자만 매칭하면(상속 규칙 이전 방식) 실제로는 손대지 않은 더 낮은 티어(상속 대상이
    // 아닌 티어)의 재고를 잘못 깎아 보일 수 있다.
    const allowedTiers = inheritedTierCandidates(selectedChallenge.tier);
    const consumed = new Map<string, number>();
    for (const jamo of sequence) consumed.set(jamo, (consumed.get(jamo) ?? 0) + 1);
    const jamoPatch: Record<string, JamoInventoryDoc> = {};
    consumed.forEach((count, jamo) => {
      let remaining = count;
      for (const tier of allowedTiers) {
        if (remaining <= 0) break;
        const entry = owned.find((o) => o.jamo === jamo && o.tier === tier);
        if (!entry) continue;
        const take = Math.min(remaining, entry.count);
        if (take <= 0) continue;
        jamoPatch[entry.docId] = { count: entry.count - take };
        remaining -= take;
      }
    });
    onJamoStateChange({ jamoInventory: jamoPatch });

    onTrackProgressChange({
      level: result.data.level,
      exp: result.data.exp,
      gold: result.data.gold,
      combatPower: result.data.combatPower,
      completedWordChallengeIds: [...trackProgress.completedWordChallengeIds, selectedChallengeId],
    });

    if (result.data.leveledUp) playSfx("levelUp");
    else playSfx("itemAcquired");
    // 16단계(누적형 장비 보상): 레벨업 여부와 무관하게 장비 획득 자체도 "기존 아이템 획득
    // 사운드"로 알린다(요청 지시대로 기존 연출 재사용) — 레벨업까지 겹치면 두 사운드가
    // 함께 짧게 겹쳐 재생될 수 있지만, 둘 다 1초 미만의 짧은 큐라 어색하지 않다.
    if (result.data.equipmentReward) {
      playSfx("itemAcquired");
      onEquipmentGranted(result.data.equipmentReward.itemId, result.data.equipmentReward.slot);
    }

    if (result.data.unlockedAchievements.length > 0) {
      onAchievementsUnlocked(result.data.unlockedAchievements);
    }

    // 챌린지 상세 화면을 곧장 닫지 않고, 설명/예문 카드를 먼저 보여준 뒤 닫기 버튼으로 닫히게 한다
    setCompletedInfo({
      word: selectedChallenge.targetWord,
      definition: result.data.definition,
      exampleSentence: result.data.exampleSentence,
      pronunciationAudioUrl: result.data.pronunciationAudioUrl,
      tierProgress: result.data.tierProgress,
      equipmentReward: result.data.equipmentReward,
    });
  }

  function closeCompletedInfo() {
    setCompletedInfo(null);
    setSelectedChallengeId(null);
    setFilledCount(0);
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>자모</h3>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button
          onClick={() => setSubTab("inventory")}
          style={{ padding: "4px 10px", background: subTab === "inventory" ? "#2a3b2e" : "transparent", border: "1px solid #4da6ff", borderRadius: 6, color: "#fff", cursor: "pointer" }}
        >
          보유 자모
        </button>
        <button
          onClick={() => setSubTab("challenges")}
          style={{ padding: "4px 10px", background: subTab === "challenges" ? "#2a3b2e" : "transparent", border: "1px solid #4da6ff", borderRadius: 6, color: "#fff", cursor: "pointer" }}
        >
          단어 도전
        </button>
      </div>

      {subTab === "inventory" && (
        <div>
          {owned.length === 0 && <p style={{ color: "#cccccc" }}>보유한 자모가 없습니다. 몬스터를 처치하면 드랍됩니다.</p>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
            {owned.map((o) => (
              <button
                key={o.docId}
                onClick={() => setSelectedJamo(o)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: selectedJamo?.docId === o.docId ? "2px solid #fff" : "1px solid #333",
                  background: TIER_COLORS[o.tier],
                  color: "#0f1a12",
                  fontWeight: "bold",
                  cursor: "pointer",
                }}
              >
                {o.jamo} ×{o.count}
              </button>
            ))}
          </div>

          {selectedJamo && (
            <div style={{ border: "1px solid #333", borderRadius: 6, padding: 10, marginBottom: 16 }}>
              <p style={{ fontSize: 12, color: "#cccccc" }}>
                {TIER_LABELS[selectedJamo.tier]} &quot;{selectedJamo.jamo}&quot; 여분을 먹물방울로 전환 (보유 {selectedJamo.count}개, 5개 초과분만 가능)
              </p>
              <input
                type="number"
                min={1}
                max={Math.max(1, selectedJamo.count - 5)}
                value={convertAmount}
                onChange={(e) => setConvertAmount(Math.max(1, Number(e.target.value)))}
                style={{ width: 60, marginRight: 8 }}
              />
              <button disabled={busy} onClick={convert}>
                먹물방울로 전환
              </button>
            </div>
          )}

          <h4>먹물방울</h4>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {visibleTiers.map((tier) => {
              const count = inkDroplets[tier]?.count ?? 0;
              return (
                <div key={tier} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>
                    <span style={{ color: TIER_COLORS[tier] }}>●</span> {TIER_LABELS[tier]} 먹물방울 {count}개
                  </span>
                  <button disabled={busy || count < 3} onClick={() => refine(tier)}>
                    정제(3개 소모)
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === "challenges" && (
        <div style={{ display: "flex", gap: 12 }}>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, flex: 1 }}>
            {Object.entries(wordChallenges).map(([id, challenge]) => {
              const completed = trackProgress.completedWordChallengeIds.includes(id);
              return (
                <li key={id} style={{ marginBottom: 4 }}>
                  <button
                    disabled={completed}
                    onClick={() => selectChallenge(id)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "6px 8px",
                      background: selectedChallengeId === id ? "#2a3b2e" : "transparent",
                      border: "1px solid #333",
                      borderRadius: 6,
                      color: completed ? "#666" : "#ffffff",
                      cursor: completed ? "default" : "pointer",
                    }}
                  >
                    {challenge.targetWord} {completed ? "✓ 완료" : ""}
                  </button>
                </li>
              );
            })}
          </ul>

          {completedInfo && (
            <div style={{ flex: 1, border: "1px solid #4ade80", borderRadius: 6, padding: 10 }}>
              <strong style={{ color: "#4ade80" }}>완성! {completedInfo.word}</strong>
              <p style={{ fontSize: 13, marginTop: 10 }}>{completedInfo.definition}</p>
              <p style={{ fontSize: 12, color: "#cccccc", fontStyle: "italic" }}>&quot;{completedInfo.exampleSentence}&quot;</p>

              {completedInfo.tierProgress && (
                <p style={{ fontSize: 12, color: "#60a5fa", marginTop: 10 }}>
                  이 티어({TIER_LABELS[completedInfo.tierProgress.tier]}) 단어{" "}
                  {completedInfo.tierProgress.completedInCycle}/{completedInfo.tierProgress.wordsRequired} 완성
                </p>
              )}

              {completedInfo.equipmentReward && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 8,
                    border: "1px solid #ffe066",
                    borderRadius: 6,
                    background: "rgba(255, 224, 102, 0.08)",
                  }}
                >
                  <strong style={{ color: "#ffe066" }}>🎁 장비 획득!</strong>
                  <p style={{ fontSize: 13, margin: "4px 0 0" }}>
                    {completedInfo.equipmentReward.name} ({RARITY_LABELS[completedInfo.equipmentReward.rarity]})
                  </p>
                </div>
              )}

              {completedInfo.pronunciationAudioUrl && (
                <button
                  onClick={() => playAudioUrl(completedInfo.pronunciationAudioUrl!)}
                  style={{ marginRight: 8, marginTop: 10 }}
                >
                  🔊 발음 듣기
                </button>
              )}
              <button onClick={closeCompletedInfo} style={{ marginTop: 10 }}>
                닫기
              </button>
            </div>
          )}

          {!completedInfo && selectedChallenge && (
            <div style={{ flex: 1, border: "1px solid #333", borderRadius: 6, padding: 10 }}>
              <strong>{selectedChallenge.targetWord}</strong>
              <p style={{ fontSize: 12, color: "#cccccc" }}>
                보상: 골드 {selectedChallenge.reward.gold} / EXP {selectedChallenge.reward.exp}
              </p>
              <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
                {sequence.map((jamo, i) => (
                  <span
                    key={i}
                    style={{
                      width: 28,
                      height: 28,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "1px solid #4da6ff",
                      borderRadius: 4,
                      background: i < filledCount ? "#4ade80" : "transparent",
                      color: i < filledCount ? "#0f1a12" : "#fff",
                    }}
                  >
                    {i < filledCount ? jamo : "?"}
                  </span>
                ))}
              </div>
              <p style={{ fontSize: 12, color: "#cccccc" }}>
                보유 자모를 순서대로 클릭하세요 (필요한 자모만 클릭됩니다 — {TIER_LABELS[selectedChallenge.tier]}{" "}
                이상 티어의 같은 자모도 사용할 수 있어요).
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {owned.map((o) => {
                  // 16단계(자모 티어 상속): 문자만 맞다고 클릭 가능한 게 아니라, 이 챌린지의
                  // 티어 이상(challengeAllowedTiers)인 재고만 실제로 사용할 수 있다 — 낮은
                  // 티어 재고는 문자가 같아도 비활성 처리(서버 검증과 동일한 규칙을 UI에 반영).
                  const tierOk = challengeAllowedTiers.includes(o.tier);
                  const clickable = o.jamo === nextNeeded && tierOk;
                  const sameJamoBlockedByTier = o.jamo === nextNeeded && !tierOk;
                  return (
                    <button
                      key={o.docId}
                      disabled={!clickable}
                      onClick={() => clickJamoForChallenge(o.jamo)}
                      title={
                        sameJamoBlockedByTier
                          ? `${TIER_LABELS[o.tier]} 자모는 ${TIER_LABELS[selectedChallenge.tier]} 단어에 사용할 수 없습니다(하위 티어)`
                          : undefined
                      }
                      style={{
                        padding: "6px 10px",
                        borderRadius: 6,
                        border: "1px solid #333",
                        background: TIER_COLORS[o.tier],
                        color: "#0f1a12",
                        fontWeight: "bold",
                        opacity: clickable ? 1 : 0.35,
                        cursor: clickable ? "pointer" : "default",
                      }}
                    >
                      {o.jamo}
                    </button>
                  );
                })}
              </div>
              <button disabled={busy || filledCount < sequence.length} onClick={completeChallenge}>
                완성
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
