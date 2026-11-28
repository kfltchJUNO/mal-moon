// config.ts와 scenes/*.ts가 서로를 import하는 순환 참조를 피하기 위해
// 캔버스 크기 상수만 별도 파일로 분리한다.
//
// GAME_WIDTH/GAME_HEIGHT는 "논리 좌표" 크기다 — 모든 씬의 UI/포탈/NPC 좌표가 이 800x600 기준으로
// 짜여 있다. 실제 캔버스는 RENDER_SCALE배(1600x1200)로 그리고, 각 씬 카메라를 그만큼 확대해
// 논리 좌표를 그대로 쓴다(src/game/camera.ts). 예전엔 800x600 캔버스를 큰 화면에 1.7배쯤 늘려
// 보여줘서 캐릭터/글자가 뭉개져 보였다.
export const GAME_WIDTH = 800;
export const GAME_HEIGHT = 600;

// 실제로 화면에 보일 캔버스 크기(4:3 레터박스)에 맞춰 1 / 1.5 / 2배 중 고른다 — 작은 화면이나
// 약한 PC에서 쓸데없이 큰 캔버스를 그리지 않도록(21단계 렉 개선, 고정 2배일 땐 학교 노트북에서 렉).
// 게임 시작 시 한 번만 정해지고, 창 크기를 바꿔도 다시 계산하지 않는다(FIT 스케일링이 맞춰줌).
function pickRenderScale(): number {
  if (typeof window === "undefined") return 2;
  const displayHeight = Math.min(window.innerHeight, window.innerWidth * (GAME_HEIGHT / GAME_WIDTH));
  const needed = (displayHeight * (window.devicePixelRatio || 1)) / GAME_HEIGHT;
  return Math.min(2, Math.max(1, Math.round(needed * 2) / 2));
}
export const RENDER_SCALE = pickRenderScale();

// 마을/필드처럼 걸어 다니는 씬에서 추가로 확대하는 배율 — 화면에 보이는 월드 범위가
// 800x600 → 약 571x429로 줄어드는 대신 캐릭터/몬스터가 1.4배 크게 보이고, 카메라가 플레이어를 따라간다.
export const WORLD_ZOOM = 1.4;
