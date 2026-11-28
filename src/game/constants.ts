// config.ts와 scenes/*.ts가 서로를 import하는 순환 참조를 피하기 위해
// 캔버스 크기 상수만 별도 파일로 분리한다.
export const GAME_WIDTH = 800;
export const GAME_HEIGHT = 600;
