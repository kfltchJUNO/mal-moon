import Phaser from "phaser";
import { TownScene } from "./scenes/TownScene";
import { FieldScene } from "./scenes/FieldScene";
import { BattleScene } from "./scenes/BattleScene";
import { TutorialScene } from "./scenes/TutorialScene";
import { MoonlitPortTownScene } from "./scenes/MoonlitPortTownScene";
import { HudScene } from "./scenes/HudScene";
import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE } from "./constants";

export function createGameConfig(parent: HTMLElement): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    // 실제 캔버스는 논리 좌표(800x600)의 RENDER_SCALE배로 그린다 — 각 씬 카메라가 같은 배율로
    // 확대해 기존 800x600 좌표를 그대로 쓴다(src/game/camera.ts, constants.ts 참고).
    width: GAME_WIDTH * RENDER_SCALE,
    height: GAME_HEIGHT * RENDER_SCALE,
    backgroundColor: "#0f1a12",
    // 예전엔 pixelArt: true(모든 텍스처 nearest 필터)였는데, 캐릭터/몬스터/NPC는 진짜 도트가 아니라
    // 256px 일러스트를 40~50px로 줄여 쓰는 거라 nearest로 줄이면 픽셀이 듬성듬성 빠져 깨져 보였다.
    // 기본(linear)으로 부드럽게 축소하고, 32px 도트 타일셋만 각 씬에서 applyCrispFilter()로 nearest 유지.
    // roundPixels는 그대로 — 서브픽셀 좌표 이동 시 타일 경계 시밍(shimmering)/이음선 방지.
    antialias: true,
    roundPixels: true,
    // RESIZE 대신 FIT — 내부 해상도는 고정한 채 화면 크기에 맞춰 캔버스만 비율 유지 스케일링(레터박스).
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
      default: "arcade",
      arcade: { debug: false },
    },
    // TownScene이 배열의 첫 씬이라 게임 부팅 시 자동으로 시작된다(7단계 — 마을 진입점).
    // TutorialScene은 자동 부팅 대상이 아니고, 신규 유저 컷신 종료 직후 /play/page.tsx가
    // scene.start("TutorialScene")으로 명시 전환한다(7단계 온보딩).
    // HudScene(미니맵/안내 문구)은 걸어 다니는 씬이 처음 뜰 때 launch하며, 목록 맨 끝이라 항상 맨 위에 그려진다.
    scene: [TownScene, FieldScene, BattleScene, TutorialScene, MoonlitPortTownScene, HudScene],
  };
}
