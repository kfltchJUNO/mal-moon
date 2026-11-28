// 한지 텍스처 톤 CSS 배경 — 원래 DialoguePanel.tsx 전용이었으나 writing 트랙 허브(/writing)도
// 같은 톤을 쓰기로 해서(CLAUDE.md "작문 트랙 콘텐츠 설계") 공용 모듈로 분리했다.
// 실제 한지 텍스처 이미지가 준비되면 PAPER_LAYER 값만 backgroundImage URL로 교체하면 된다.
export const PAPER_LAYER =
  "radial-gradient(ellipse at 22% 18%, rgba(255,250,232,0.4), transparent 42%)," +
  "radial-gradient(ellipse at 78% 82%, rgba(120,90,50,0.18), transparent 48%)," +
  "radial-gradient(ellipse at 50% 105%, rgba(90,65,35,0.28), transparent 55%)," +
  "linear-gradient(135deg, #f4e8c8 0%, #ecdcae 30%, #e0cb98 55%, #d0b87e 78%, #b99d66 100%)";

// 종이 가장자리가 살짝 그을린 듯 어두워지는 비네트 — PAPER_LAYER 위에 덧씌운다
export const VIGNETTE_LAYER = "radial-gradient(ellipse at center, transparent 52%, rgba(69,45,20,0.4) 100%)";
