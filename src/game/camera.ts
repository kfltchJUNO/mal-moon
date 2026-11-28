import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH, RENDER_SCALE, WORLD_ZOOM } from "./constants";

// 화면 고정 씬(BattleScene, HudScene): 논리 좌표 800x600이 캔버스 전체에 정확히 맞도록 확대만 한다.
export function setupScreenCamera(scene: Phaser.Scene) {
  scene.cameras.main.setZoom(RENDER_SCALE).centerOn(GAME_WIDTH / 2, GAME_HEIGHT / 2);
}

// 걸어 다니는 씬(마을/필드/튜토리얼): 한 단계 더 확대하고 월드 경계 안에서 플레이어를 따라간다.
// lerp(0.1)로 방향 전환 시 카메라가 뚝뚝 끊기지 않게 살짝 완충한다.
export function setupWorldCamera(
  scene: Phaser.Scene,
  target: Phaser.GameObjects.GameObject,
  worldWidth: number,
  worldHeight: number
) {
  const camera = scene.cameras.main;
  camera.setBounds(0, 0, worldWidth, worldHeight);
  camera.setZoom(RENDER_SCALE * WORLD_ZOOM);
  camera.startFollow(target, true, 0.1, 0.1);
}

// 타일셋은 32px 도트 그림이라 확대할 때 선명하게(nearest) — 그 외 캐릭터/몬스터/NPC 그림은
// 고해상도 일러스트를 줄여 쓰는 거라 기본(linear)으로 부드럽게 축소되게 둔다.
export function applyCrispFilter(scene: Phaser.Scene, key: string) {
  if (scene.textures.exists(key)) {
    scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
}

// 카메라 확대와 무관하게 항상 화면 전체를 덮는 배경 이미지(scrollFactor 0). 확대된 카메라는
// 캔버스 중심을 기준으로 확대하므로, 캔버스 중심에 두고 "캔버스 크기 ÷ 확대율"로 맞추면 화면을 꽉 채운다.
export function fillCameraBackdrop(scene: Phaser.Scene, image: Phaser.GameObjects.Image) {
  const camera = scene.cameras.main;
  image
    .setScrollFactor(0)
    .setPosition(camera.width / 2, camera.height / 2)
    .setDisplaySize(camera.width / camera.zoom, camera.height / camera.zoom);
}
