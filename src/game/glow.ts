import Phaser from "phaser";

// 캐릭터/아바타 테두리 빛(칭호 등급, 전투 화면). 예전엔 postFX.addGlow였는데, postFX는 효과가 붙은
// 물체마다 "캔버스 전체 크기"로 한 번 더 그리는 방식이라 캔버스를 2배(21단계)로 키운 뒤 무거워졌다.
// preFX는 물체 자신의 텍스처 크기만큼만 그려서 훨씬 가볍다. 단, preFX는 원본 텍스처 해상도
// 기준으로 계산되므로(256px 그림을 40~150px로 줄여 쓰는 중), 빛 두께를 화면에 보이는 크기 기준으로
// 맞추려면 "보이는 두께 ÷ 축소 배율"만큼 원본 픽셀 거리로 환산해야 예전과 비슷하게 보인다.
const GLOW_DISPLAY_DISTANCE = 6;
const MAX_GLOW_TEXTURE_DISTANCE = 48;

export function setImageGlow(image: Phaser.GameObjects.Image, color: number | null, strength = 2) {
  const fx = image.preFX;
  if (!fx) return; // Canvas 렌더러 등 FX 미지원 환경
  fx.clear();
  if (color === null) return;
  const distance = Math.min(MAX_GLOW_TEXTURE_DISTANCE, Math.ceil(GLOW_DISPLAY_DISTANCE / Math.max(image.scaleX, 0.01)));
  fx.setPadding(distance);
  fx.addGlow(color, strength, 0, false, 0.1, distance);
}
