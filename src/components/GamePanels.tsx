"use client";

import { useEffect, useState } from "react";
import type Phaser from "phaser";
import type { UserDoc } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";
import type { EquipmentDoc, EquipmentSlot, InventoryItemDoc } from "@/types/equipment";
import type { InkDropletDoc, JamoInventoryDoc, WordChallengeDoc } from "@/types/jamo";
import type { AchievementDoc, UnlockedAchievementDoc } from "@/types/achievement";
import { playSfx } from "@/lib/sfx";
import type { EquipResult } from "./panels/InventoryPanel";
import InventoryPanel from "./panels/InventoryPanel";
import EquipmentPanel from "./panels/EquipmentPanel";
import StatsPanel from "./panels/StatsPanel";
import SkillsPanel from "./panels/SkillsPanel";
import SettingsPanel from "./panels/SettingsPanel";
import JamoPanel from "./panels/JamoPanel";
import AchievementsPanel from "./panels/AchievementsPanel";
import CollectionPanel from "./panels/CollectionPanel";
import QuestPanel from "./panels/QuestPanel";

interface DefeatedMonsterDoc {
  name: string;
  firstDefeatedAt: number;
}

// "settings"는 I/E/T/K 탭 그룹과 별개로 우측 상단 톱니바퀴 버튼으로만 진입한다(탭바에 안 넣음).
// "jamo"/"achievements"/"collection"은 기존 IETK 탭 그룹에 합류(새 진입 버튼을 늘리지 않음).
// 15단계: 업적은 "U"(WASD 이동의 A와 충돌 방지), 도감은 요청대로 "C" — 둘 다 전역 window
// keydown이라 Phaser 씬의 폴링 방식 이동 키(A/D/W/S)와는 겹치지 않지만, 미리 예약된
// 키(F=상호작용, ESC=닫기)만 피하면 됐다.
type PanelKey =
  | "inventory"
  | "equipment"
  | "stats"
  | "skills"
  | "jamo"
  | "achievements"
  | "collection"
  | "quests"
  | "settings";

// KeyboardEvent.code는 물리적 키 위치 기준이라 자판 레이아웃(한/영)과 무관하게 항상 동일하게 들어온다
// 23단계: 일일 퀘스트는 Q(이동 키 WASD/화살표, F=상호작용과 겹치지 않음).
const KEY_TO_PANEL: Record<string, PanelKey> = {
  KeyI: "inventory",
  KeyE: "equipment",
  KeyT: "stats",
  KeyK: "skills",
  KeyJ: "jamo",
  KeyU: "achievements",
  KeyC: "collection",
  KeyQ: "quests",
};

const TAB_LABELS: Record<Exclude<PanelKey, "settings">, string> = {
  quests: "퀘스트 (Q)",
  inventory: "인벤토리 (I)",
  equipment: "장비 (E)",
  stats: "스탯/특성 (T)",
  skills: "스킬 (K)",
  jamo: "자모 (J)",
  achievements: "업적 (U)",
  collection: "도감 (C)",
};

interface JamoStatePatch {
  jamoInventory?: Record<string, JamoInventoryDoc>;
  inkDroplets?: Record<string, InkDropletDoc>;
}

interface GamePanelsProps {
  gameInstance: Phaser.Game | null;
  // 12.19단계(API 전환): userDoc은 이제 계정 단위 필드(settings/track 등)만 쓰이고, 레벨/골드/
  // 장비 등 게임플레이 진행도는 trackProgress로 분리됐다 — SettingsPanel/JamoPanel(.track만)은
  // userDoc을, StatsPanel/SkillsPanel/EquipmentPanel/JamoPanel(진행도)은 trackProgress를 본다.
  userDoc: UserDoc;
  trackProgress: TrackProgressDoc;
  inventory: Record<string, InventoryItemDoc>;
  equipmentCatalog: Record<string, EquipmentDoc>;
  jamoInventory: Record<string, JamoInventoryDoc>;
  inkDroplets: Record<string, InkDropletDoc>;
  wordChallenges: Record<string, WordChallengeDoc>;
  // 15단계(도전 과제/도감)
  achievements: Record<string, AchievementDoc>;
  unlockedAchievements: Record<string, UnlockedAchievementDoc>;
  defeatedMonsters: Record<string, DefeatedMonsterDoc>;
  onUserDocChange: (partial: Partial<UserDoc>) => void;
  onTrackProgressChange: (partial: Partial<TrackProgressDoc>) => void;
  onEquipResult: (result: EquipResult, newItemId: string | null) => void;
  onJamoStateChange: (patch: JamoStatePatch) => void;
  onAchievementsUnlocked: (list: { id: string; title: string }[]) => void;
  // 16단계(누적형 장비 보상)
  onEquipmentGranted: (itemId: string, slot: EquipmentSlot) => void;
}

export default function GamePanels({
  gameInstance,
  userDoc,
  trackProgress,
  inventory,
  equipmentCatalog,
  jamoInventory,
  inkDroplets,
  wordChallenges,
  achievements,
  unlockedAchievements,
  defeatedMonsters,
  onUserDocChange,
  onTrackProgressChange,
  onEquipResult,
  onJamoStateChange,
  onAchievementsUnlocked,
  onEquipmentGranted,
}: GamePanelsProps) {
  const [activePanel, setActivePanel] = useState<PanelKey | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.code === "Escape") {
        setActivePanel(null);
        return;
      }
      // 입력칸에 글자를 치는 중이면(훈장님 문제 관리 창 등) 단축키로 패널을 열지 않는다.
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      const panel = KEY_TO_PANEL[e.code];
      if (!panel) return;
      setActivePanel((prev) => (prev === panel ? null : panel));
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // 패널이 열려있는 동안 필드 이동/조우 판정을 막도록 Phaser registry에 알림
  useEffect(() => {
    gameInstance?.registry.set("uiPanelOpen", activePanel !== null);
  }, [gameInstance, activePanel]);

  // UI 버튼 클릭음을 전역적으로 연결 — 버튼마다 개별 onClick을 손대는 대신, document 레벨에서
  // <button> 클릭을 캡처해서 한 곳에서 재생한다(이 컴포넌트가 마운트된 동안 렌더되는 모든 패널의
  // 버튼을 자동으로 포함, 새 버튼이 추가돼도 따로 연결할 필요 없음).
  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (e.target instanceof HTMLElement && e.target.closest("button")) {
        playSfx("click");
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  const settingsButtonStyle: React.CSSProperties = {
    position: "fixed",
    top: 16,
    right: 16,
    zIndex: 20,
    width: 36,
    height: 36,
    borderRadius: "50%",
    background: activePanel === "settings" ? "#2a3b2e" : "rgba(0,0,0,0.4)",
    border: "1px solid #4da6ff",
    color: "#ffffff",
    fontSize: 18,
    cursor: "pointer",
  };

  const hintStyle: React.CSSProperties = {
    position: "fixed",
    top: 16,
    left: 16,
    zIndex: 20,
    color: "#ffffff",
    fontSize: 13,
    background: "rgba(0,0,0,0.4)",
    padding: "6px 10px",
    borderRadius: 6,
  };

  const backdropStyle: React.CSSProperties = {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.5)",
    zIndex: 21,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  };

  const panelStyle: React.CSSProperties = {
    width: "min(560px, 96vw)",
    maxHeight: "75vh",
    overflowY: "auto",
    background: "#0f1a12",
    border: "1px solid #4da6ff",
    borderRadius: 8,
    padding: 20,
    color: "#ffffff",
  };

  const tabButtonStyle = (key: PanelKey): React.CSSProperties => ({
    padding: "4px 10px",
    background: activePanel === key ? "#2a3b2e" : "transparent",
    border: "1px solid #4da6ff",
    borderRadius: 6,
    color: "#ffffff",
    cursor: "pointer",
  });

  return (
    <>
      <div style={hintStyle}>Q 퀘스트 · I 인벤토리 · E 장비 · T 스탯 · K 스킬 · J 자모 · U 업적 · C 도감 · ESC 닫기</div>
      <button
        style={settingsButtonStyle}
        onClick={() => setActivePanel((prev) => (prev === "settings" ? null : "settings"))}
        aria-label="환경설정"
        title="환경설정"
      >
        ⚙
      </button>
      {activePanel && (
        <div style={backdropStyle} onClick={() => setActivePanel(null)}>
          <div style={panelStyle} onClick={(e) => e.stopPropagation()}>
            {activePanel !== "settings" && (
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                {(Object.keys(TAB_LABELS) as Exclude<PanelKey, "settings">[]).map((key) => (
                  <button key={key} onClick={() => setActivePanel(key)} style={tabButtonStyle(key)}>
                    {TAB_LABELS[key]}
                  </button>
                ))}
              </div>
            )}

            {activePanel === "settings" && <SettingsPanel userDoc={userDoc} onUserDocChange={onUserDocChange} />}

            {activePanel === "quests" && <QuestPanel onTrackProgressChange={onTrackProgressChange} />}

            {activePanel === "inventory" && (
              <InventoryPanel inventory={inventory} equipmentCatalog={equipmentCatalog} onEquipResult={onEquipResult} />
            )}
            {activePanel === "equipment" && (
              <EquipmentPanel
                trackProgress={trackProgress}
                inventory={inventory}
                equipmentCatalog={equipmentCatalog}
                onEquipResult={onEquipResult}
              />
            )}
            {activePanel === "stats" && (
              <StatsPanel trackProgress={trackProgress} onTrackProgressChange={onTrackProgressChange} />
            )}
            {activePanel === "skills" && (
              <SkillsPanel trackProgress={trackProgress} onTrackProgressChange={onTrackProgressChange} />
            )}
            {activePanel === "jamo" && (
              <JamoPanel
                track={userDoc.track}
                trackProgress={trackProgress}
                jamoInventory={jamoInventory}
                inkDroplets={inkDroplets}
                wordChallenges={wordChallenges}
                onJamoStateChange={onJamoStateChange}
                onTrackProgressChange={onTrackProgressChange}
                onAchievementsUnlocked={onAchievementsUnlocked}
                onEquipmentGranted={onEquipmentGranted}
              />
            )}
            {activePanel === "achievements" && (
              <AchievementsPanel achievements={achievements} unlockedAchievements={unlockedAchievements} />
            )}
            {activePanel === "collection" && (
              <CollectionPanel
                defeatedMonsters={defeatedMonsters}
                wordChallenges={wordChallenges}
                completedWordChallengeIds={trackProgress.completedWordChallengeIds}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
