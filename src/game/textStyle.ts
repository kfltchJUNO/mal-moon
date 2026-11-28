import Phaser from "phaser";

// Phaser Text 기본 fontFamily('Courier')는 한글 글리프가 없어 브라우저가 폴백 폰트를
// 골라 쓰는데, 완성형 음절은 그럭저럭 렌더링되지만 자모 단독 문자(ㄱㄴㄹ 등)는 다른
// 폴백 경로를 타면서 눈에 띄게 깨진다(BattleScene 자모 획득 메시지에서 확인됨).
// 모든 씬의 this.add.text()는 이 상수/헬퍼를 거쳐서 Pretendard를 명시해야 한다.
export const GAME_FONT_FAMILY = "Pretendard, sans-serif";

export function createTextStyle(overrides: Phaser.Types.GameObjects.Text.TextStyle = {}): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: GAME_FONT_FAMILY,
    ...overrides,
  };
}
