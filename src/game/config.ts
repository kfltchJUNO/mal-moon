import Phaser from "phaser";
import { TownScene } from "./scenes/TownScene";
import { FieldScene } from "./scenes/FieldScene";
import { BattleScene } from "./scenes/BattleScene";
import { TutorialScene } from "./scenes/TutorialScene";
import { MoonlitPortTownScene } from "./scenes/MoonlitPortTownScene";
import { GAME_HEIGHT, GAME_WIDTH } from "./constants";

export function createGameConfig(parent: HTMLElement): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: "#0f1a12",
    // 도트 그래픽(캐릭터/몬스터/타일셋)이 기본 bilinear 필터링으로 흐릿하게 스케일링되고
    // 있었음 — pixelArt: true로 nearest-neighbor 필터링 강제, roundPixels: true로 서브픽셀
    // 좌표 이동 시 타일 경계 시밍(shimmering)/이음선까지 함께 방지.
    pixelArt: true,
    roundPixels: true,
    // RESIZE 대신 FIT 채택 — 모든 씬이 GAME_WIDTH/GAME_HEIGHT(800x600) 기준 절대좌표로
    // UI/포탈/NPC 위치를 하드코딩하고 있어서, RESIZE로 내부 해상도 자체가 바뀌면 그 좌표들이
    // 전부 어긋난다. FIT은 내부 해상도(800x600)는 고정한 채 화면 크기에 맞춰 캔버스만
    // 비율 유지 스케일링(여백은 레터박스)하므로 기존 좌표 체계를 안 건드리고 전체화면 대응 가능.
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
    scene: [TownScene, FieldScene, BattleScene, TutorialScene, MoonlitPortTownScene],
  };
}
