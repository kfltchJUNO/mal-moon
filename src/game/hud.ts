import type Phaser from "phaser";

// 걸어 다니는 씬(마을/필드/튜토리얼)이 HudScene에 넘겨주는 화면 정보. 미니맵과 안내 문구는
// 카메라 확대와 무관하게 화면에 고정돼야 해서, 각 씬이 직접 그리지 않고 HudScene이 그린다.
export type MinimapMarkerKind = "portal" | "npc" | "landmark" | "named" | "common" | "mini";

export interface MinimapMarker {
  kind: MinimapMarkerKind;
  x: number;
  y: number;
  // 포탈처럼 영역이 있는 표시만 크기를 갖는다(월드 좌표 기준).
  width?: number;
  height?: number;
}

export interface HudSnapshot {
  title: string;
  hint: string;
  groundColor: number;
  worldWidth: number;
  worldHeight: number;
  player: { x: number; y: number };
  view: { x: number; y: number; width: number; height: number };
  markers: MinimapMarker[];
  // 화면 상단 중앙의 짧은 알림(필드 미니몹 콤보 등). 없으면 null.
  banner: { text: string; color: string } | null;
}

export interface HudSource {
  getHudSnapshot(): HudSnapshot | null;
}

export const HUD_SOURCE_SCENES = ["FieldScene", "TownScene", "TutorialScene", "MoonlitPortTownScene"];

// 걸어 다니는 씬이 create()에서 호출 — HudScene은 씬 전환과 무관하게 계속 떠 있는 오버레이라
// 처음 한 번만 띄우면 된다.
export function ensureHudRunning(scene: Phaser.Scene) {
  if (!scene.scene.isActive("HudScene")) {
    scene.scene.launch("HudScene");
  }
}

export function cameraView(scene: Phaser.Scene): HudSnapshot["view"] {
  const view = scene.cameras.main.worldView;
  return { x: view.x, y: view.y, width: view.width, height: view.height };
}
