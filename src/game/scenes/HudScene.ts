import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "../constants";
import { setupScreenCamera } from "../camera";
import { createTextStyle } from "../textStyle";
import { HUD_SOURCE_SCENES, type HudSnapshot, type HudSource, type MinimapMarkerKind } from "../hud";

// 화면 고정 오버레이: 좌상단 미니맵 + 하단 안내 문구 + 상단 알림. 걸어 다니는 씬은 카메라가
// 확대/스크롤되므로 화면에 붙어 있어야 하는 요소를 직접 그리면 위치가 어긋난다 — 그래서 이 씬이
// 논리 좌표(800x600) 그대로 따로 그린다. config.ts의 씬 목록 맨 끝이라 항상 가장 위에 그려진다.

// 좌상단 React 단축키 안내 줄(play/page.tsx) 바로 아래.
const MINIMAP_X = 10;
const MINIMAP_Y = 34;
const MINIMAP_WIDTH = 150;
const MINIMAP_TITLE_HEIGHT = 16;
const MINIMAP_PADDING = 4;
// 미니맵은 초당 20번만 다시 그린다(렉 개선 — 매 프레임 다시 그릴 만큼 빨리 변하지 않음).
const MINIMAP_REDRAW_INTERVAL_MS = 50;

const MARKER_STYLES: Record<MinimapMarkerKind, { color: number; radius: number }> = {
  portal: { color: 0x60a5fa, radius: 0 },
  npc: { color: 0xffe066, radius: 2.5 },
  landmark: { color: 0xfbbf24, radius: 2.5 },
  named: { color: 0xff5a5a, radius: 2.5 },
  common: { color: 0xffa94d, radius: 2 },
  mini: { color: 0xc084fc, radius: 1.5 },
};

export class HudScene extends Phaser.Scene {
  private graphics!: Phaser.GameObjects.Graphics;
  private titleText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private bannerText!: Phaser.GameObjects.Text;
  private fpsText!: Phaser.GameObjects.Text;
  private nextMinimapDrawAt = 0;

  constructor() {
    super("HudScene");
  }

  create() {
    setupScreenCamera(this);
    this.scene.bringToTop();

    this.graphics = this.add.graphics();
    this.titleText = this.add.text(0, 0, "", createTextStyle({ fontSize: "11px", color: "#e5f0ff", fontStyle: "bold" }));
    this.hintText = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 8, "", {
        ...createTextStyle({ fontSize: "12px", color: "#ffffff" }),
        backgroundColor: "rgba(0,0,0,0.45)",
        padding: { x: 8, y: 3 },
      })
      .setOrigin(0.5, 1);
    this.bannerText = this.add
      .text(GAME_WIDTH / 2, 46, "", createTextStyle({ fontSize: "16px", color: "#ffe066", fontStyle: "bold" }))
      .setOrigin(0.5);

    // F9: 화면 우하단에 초당 프레임 수(FPS) 표시 — 렉 체감 확인용, 기본은 숨김.
    this.fpsText = this.add
      .text(GAME_WIDTH - 8, GAME_HEIGHT - 8, "", {
        ...createTextStyle({ fontSize: "11px", color: "#7dd3fc" }),
        backgroundColor: "rgba(0,0,0,0.55)",
        padding: { x: 4, y: 2 },
      })
      .setOrigin(1, 1)
      .setVisible(false);
    this.input.keyboard?.on("keydown-F9", () => this.fpsText.setVisible(!this.fpsText.visible));
  }

  update(time: number) {
    if (this.fpsText.visible) {
      this.fpsText.setText(`FPS ${Math.round(this.game.loop.actualFps)} · 해상도 x${this.cameras.main.zoom}`);
    }

    const snapshot = this.findSnapshot();
    const visible = snapshot !== null;
    this.graphics.setVisible(visible);
    this.titleText.setVisible(visible);
    this.hintText.setVisible(visible);
    this.bannerText.setVisible(snapshot !== null && snapshot.banner !== null);
    if (!snapshot) return;

    this.hintText.setText(snapshot.hint);
    if (snapshot.banner) this.bannerText.setText(snapshot.banner.text).setColor(snapshot.banner.color);
    if (time >= this.nextMinimapDrawAt) {
      this.nextMinimapDrawAt = time + MINIMAP_REDRAW_INTERVAL_MS;
      this.drawMinimap(snapshot);
    }
  }

  // 전투(BattleScene) 중에는 숨긴다 — 이 씬이 전투 화면보다 위에 그려지기 때문.
  private findSnapshot(): HudSnapshot | null {
    if (this.scene.isActive("BattleScene")) return null;
    for (const key of HUD_SOURCE_SCENES) {
      if (!this.scene.isActive(key)) continue;
      const source = this.scene.get(key) as Phaser.Scene & Partial<HudSource>;
      const snapshot = source.getHudSnapshot?.();
      if (snapshot) return snapshot;
    }
    return null;
  }

  private drawMinimap(snapshot: HudSnapshot) {
    const g = this.graphics;
    g.clear();

    const mapWidth = MINIMAP_WIDTH - MINIMAP_PADDING * 2;
    const scale = mapWidth / snapshot.worldWidth;
    const mapHeight = snapshot.worldHeight * scale;
    const mapX = MINIMAP_X + MINIMAP_PADDING;
    const mapY = MINIMAP_Y + MINIMAP_TITLE_HEIGHT;
    const panelHeight = MINIMAP_TITLE_HEIGHT + mapHeight + MINIMAP_PADDING;
    const toX = (x: number) => mapX + x * scale;
    const toY = (y: number) => mapY + y * scale;

    g.fillStyle(0x0b1410, 0.78).fillRoundedRect(MINIMAP_X, MINIMAP_Y, MINIMAP_WIDTH, panelHeight, 6);
    g.lineStyle(1, 0x4da6ff, 0.8).strokeRoundedRect(MINIMAP_X, MINIMAP_Y, MINIMAP_WIDTH, panelHeight, 6);
    g.fillStyle(snapshot.groundColor, 0.85).fillRect(mapX, mapY, mapWidth, mapHeight);
    this.titleText.setText(snapshot.title).setPosition(MINIMAP_X + 6, MINIMAP_Y + 2);

    for (const marker of snapshot.markers) {
      const style = MARKER_STYLES[marker.kind];
      if (marker.width && marker.height) {
        const w = Math.max(4, marker.width * scale);
        const h = Math.max(3, marker.height * scale);
        g.lineStyle(1, style.color, 1).strokeRect(toX(marker.x) - w / 2, toY(marker.y) - h / 2, w, h);
      } else {
        g.fillStyle(style.color, 1).fillCircle(toX(marker.x), toY(marker.y), style.radius);
      }
    }

    // 지금 화면에 보이는 범위
    const view = snapshot.view;
    g.lineStyle(1, 0xffffff, 0.55).strokeRect(toX(view.x), toY(view.y), view.width * scale, view.height * scale);

    // 플레이어 — 테두리 있는 흰 점
    g.fillStyle(0x000000, 0.8).fillCircle(toX(snapshot.player.x), toY(snapshot.player.y), 4);
    g.fillStyle(0xffffff, 1).fillCircle(toX(snapshot.player.x), toY(snapshot.player.y), 3);
  }
}
