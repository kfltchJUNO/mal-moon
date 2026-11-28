// 달빛나루(신규 마을 2번째) 타일셋 인제스트 스크립트
// 사용법: npm run ingest-moonlit-port-assets
//
// data/raw-assets/map/달빛나루.png는 첫마을.png/초급사냥터.png와 달리 128px 균일 그리드가 아니라
// (도크 판자/보트/랜턴/암석/성운 배경 조각 등이 자유 배치된) 혼합 레퍼런스 시트다 — 그래서
// GRID_CELL 기반 col*128 계산 대신, 이 이미지 안에서 실제로 반복 타일링 가능한 "돌바닥+은하수"
// 구획 하나를 찾아 각 변형 타일의 좌표를 직접 실측해 크롭했다(Read 도구로 원화를 직접 눈으로
// 확인 후 여러 차례 시험 크롭으로 경계를 맞춤 — 첫마을.png 계열과 다른 원화 포맷이라 어쩔 수 없이
// 필요했던 예외적 확인, "작업 효율" 원칙상 이미지 내용을 함부로 열어보지 않는다는 방침은
// 균일 그리드라고 이미 확인된 원화에는 계속 그대로 적용).
//
// 3종 타일(기본 균열 돌바닥 + 별자리 다이아몬드 문양 + 금빛 균열 문양)을 town_tiles.png/
// field_tiles.png와 동일한 3x1 32px 미니 타일셋으로 합성 — "기본/변형1/변형2" 규칙 그대로 재사용.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SRC_PATH = path.resolve(process.cwd(), "data/raw-assets/map/달빛나루.png");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/tilesets/moonlit_port");
const OUT_PATH = path.join(OUT_DIR, "moonlit_port_tiles.png");

const TILE_SIZE = 32;

// 실측 크롭 좌표(원본 2816x1536 기준) — 돌바닥 타일 한 행에서 안전하게(경계선 침범 없이) 확인된 3종.
interface TileCrop {
  left: number;
  top: number;
  size: number;
}

const TILE_CROPS: TileCrop[] = [
  { left: 1253, top: 585, size: 145 }, // 기본: 균열 돌바닥
  { left: 1463, top: 585, size: 145 }, // 변형1: 별자리 다이아몬드 문양
  { left: 1655, top: 585, size: 145 }, // 변형2: 금빛 균열 문양
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const cellBuffers: Buffer[] = [];
  for (const { left, top, size } of TILE_CROPS) {
    const buf = await sharp(SRC_PATH)
      .extract({ left, top, width: size, height: size })
      .resize(TILE_SIZE, TILE_SIZE)
      .png()
      .toBuffer();
    cellBuffers.push(buf);
  }

  const composite = cellBuffers.map((buf, i) => ({ input: buf, left: i * TILE_SIZE, top: 0 }));
  await sharp({
    create: {
      width: cellBuffers.length * TILE_SIZE,
      height: TILE_SIZE,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(composite)
    .png({ compressionLevel: 9 })
    .toFile(OUT_PATH);

  console.log(`[ingest] 달빛나루 타일셋 완료 → ${OUT_PATH}`);
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
