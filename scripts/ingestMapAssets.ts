// 중급/고급 사냥터 정식 타일셋+원경, 첫마을 추가 소품 인제스트 스크립트
// 사용법: npm run ingest-map-assets
//
// data/raw-assets/map/ 의 신규 원화 5장을 처리한다. 기존 town_tiles.png/field_tiles.png와
// 동일한 방식(128px 그리드 원화에서 대표 타일 몇 종만 32px로 잘라 미니 타일셋 제작, 7단계 참고)
// 을 스크립트로 재현 가능하게 옮겼다.
//
// 1) 지형 타일셋(오래된 숲 추가.png / 폐허유적 추가.png): 128px 그리드에서 대표 타일 3종의
//    중앙 부분만(타일 사이 마젠타 경계선을 피하기 위해 안쪽으로 margin을 두고) 크롭해 32px로
//    축소, field_tiles.png와 동일한 3x1 미니 타일셋으로 합성.
// 2) 원경 레이어(중급사냥터-오래된숲(레이어이미지).png / 폐허유적 배경 추가.png): 마젠타 키잉
//    대상이 아닌 완결된 배경 그림이라 크롭 없이 800x600(게임 캔버스 크기)에 맞춰 cover 리사이즈만.
// 3) 첫마을 소품(첫마을 추가 오브젝트.png): 참조 시트가 마젠타가 아니라 이미 완성된 지면(흙길/
//    잔디) 위에 오브젝트가 놓인 형태라, 각 오브젝트 주변을 여유 있게 사각 크롭한 뒤 "가장자리에서
//    시작하는 flood-fill"로 배경만 투명화한다(마젠타 키잉과 달리 배경색이 흙길 갈색/잔디 초록
//    등 다양해서 절대 색상 판별 대신 이 방식을 쓴다 — 매직완드 도구와 동일한 원리, 오브젝트에
//    안 붙어있는 배경 영역만 제거되므로 오브젝트 내부에 비슷한 색이 있어도 안전).
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/map");
const TILESET_OUT_DIR = path.resolve(process.cwd(), "public/assets/tilesets/field");
const PROP_OUT_DIR = path.resolve(process.cwd(), "public/assets/tilesets/town/props");

const TILE_SIZE = 32;
const GRID_CELL = 128;

// ── 1) 지형 타일 3종 크롭 스펙(그리드 col/row는 0-index, margin은 타일 사이 경계선 회피용) ──
interface TileSpec {
  col: number;
  row: number;
  margin: number;
}

async function buildTileset(sourceFile: string, specs: TileSpec[], outPath: string) {
  const cellBuffers: Buffer[] = [];
  for (const { col, row, margin } of specs) {
    const inner = GRID_CELL - margin * 2;
    const buf = await sharp(path.join(RAW_DIR, sourceFile))
      .extract({ left: col * GRID_CELL + margin, top: row * GRID_CELL + margin, width: inner, height: inner })
      .resize(TILE_SIZE, TILE_SIZE)
      .png()
      .toBuffer();
    cellBuffers.push(buf);
  }
  const composite = cellBuffers.map((buf, i) => ({ input: buf, left: i * TILE_SIZE, top: 0 }));
  await sharp({
    create: { width: cellBuffers.length * TILE_SIZE, height: TILE_SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composite)
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[ingest] 타일셋 → ${outPath}`);
}

// 오래된 숲: 연한 낙엽바닥, 짙은 낙엽바닥, 이끼돌바닥(왼쪽부터 3x1 그리드, field_tiles.png와 동일 순서 규칙)
const FOREST_TILES: TileSpec[] = [
  { col: 0, row: 0, margin: 30 }, // 연한 낙엽
  { col: 2, row: 0, margin: 30 }, // 짙은 낙엽
  { col: 8, row: 0, margin: 30 }, // 이끼돌
];

// 폐허 유적: 무결점 돌바닥 → 균열 진행 3단계
const RUINS_TILES: TileSpec[] = [
  { col: 0, row: 0, margin: 26 },
  { col: 1, row: 0, margin: 26 },
  { col: 2, row: 0, margin: 26 },
];

// ── 2) 원경 레이어: 크롭 없이 800x600(GAME_WIDTH x GAME_HEIGHT) cover 리사이즈 ──
async function buildBackground(sourceFile: string, outPath: string) {
  await sharp(path.join(RAW_DIR, sourceFile))
    .resize({ width: 800, height: 600, fit: "cover" })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[ingest] 원경 → ${outPath}`);
}

// ── 3) 첫마을 소품: 크롭 + flood-fill 배경 제거 + trim ──
interface PropSpec {
  left: number;
  top: number;
  width: number;
  height: number;
  outName: string;
}

const PROPS: PropSpec[] = [
  { left: 465, top: 1282, width: 245, height: 165, outName: "bench" },
  { left: 740, top: 1252, width: 190, height: 210, outName: "sign_village" },
  { left: 937, top: 1252, width: 190, height: 210, outName: "sign_market" },
  { left: 1662, top: 1220, width: 190, height: 240, outName: "stone_lantern" },
  { left: 2176, top: 1210, width: 280, height: 170, outName: "haystack" },
  { left: 2530, top: 1235, width: 280, height: 210, outName: "well" },
  { left: 1880, top: 850, width: 350, height: 360, outName: "cherry_tree" },
];

// 색상 거리(유클리드, RGB) — 이 이하면 "배경과 같은 색"으로 간주. 원화 배경(흙길/잔디)이
// 거의 flat color라 여유 있게 잡아도 오브젝트를 침식하지 않는다(실측 후 확정한 값).
const COLOR_DIST_THRESHOLD = 34;

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

// 네 모서리 중 가장 흔한(대표) 배경색을 시드로 삼아, 이미지 가장자리에서 시작하는 BFS로
// 그 색과 가까운 픽셀만 투명화한다 — 오브젝트 내부에 배경과 비슷한 색이 있어도 가장자리와
// 연결돼 있지 않으면 안전(매직완드/flood-fill 도구와 동일 원리).
function floodFillBackground(data: Buffer, width: number, height: number, channels: number) {
  const total = width * height;
  const pixelAt = (idx: number) => {
    const o = idx * channels;
    return { r: data[o], g: data[o + 1], b: data[o + 2] };
  };

  const corners = [pixelAt(0), pixelAt(width - 1), pixelAt(total - width), pixelAt(total - 1)];
  const seed = {
    r: Math.round(corners.reduce((s, c) => s + c.r, 0) / corners.length),
    g: Math.round(corners.reduce((s, c) => s + c.g, 0) / corners.length),
    b: Math.round(corners.reduce((s, c) => s + c.b, 0) / corners.length),
  };

  const visited = new Uint8Array(total);
  const stack: number[] = [];
  // 네 변 전체를 시작점으로 큐잉(모서리 4점만이 아니라 가장자리 전체 — 오브젝트가 가장자리
  // 일부에 닿아있어도 나머지 배경 가장자리에서부터 정상적으로 확산되도록).
  for (let x = 0; x < width; x++) {
    stack.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    stack.push(y * width, y * width + width - 1);
  }

  let removed = 0;
  while (stack.length > 0) {
    const idx = stack.pop()!;
    if (visited[idx]) continue;
    visited[idx] = 1;
    const { r, g, b } = pixelAt(idx);
    if (colorDist(r, g, b, seed.r, seed.g, seed.b) > COLOR_DIST_THRESHOLD) continue;
    data[idx * channels + 3] = 0;
    removed++;
    const x = idx % width;
    const y = (idx / width) | 0;
    if (x > 0 && !visited[idx - 1]) stack.push(idx - 1);
    if (x < width - 1 && !visited[idx + 1]) stack.push(idx + 1);
    if (y > 0 && !visited[idx - width]) stack.push(idx - width);
    if (y < height - 1 && !visited[idx + width]) stack.push(idx + width);
  }
  return removed;
}

const PROP_MAX_DIMENSION = 160; // 마을 소품 표시 크기 대비 여유(캐릭터 표시 높이 40~150px대와 비슷한 급)
const PROP_TRIM_PADDING = 4;

async function buildProp(spec: PropSpec) {
  const { left, top, width, height, outName } = spec;
  const { data, info } = await sharp(path.join(RAW_DIR, "첫마을 추가 오브젝트.png"))
    .extract({ left, top, width, height })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const removed = floodFillBackground(data, info.width, info.height, info.channels);
  console.log(`  [flood-fill] ${outName}: 배경 ${removed}px 투명화`);

  const trimmedBuf = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .trim({ threshold: 10 })
    .png()
    .toBuffer();
  const resizedBuf = await sharp(trimmedBuf)
    .resize({ width: PROP_MAX_DIMENSION, height: PROP_MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  const outPath = path.join(PROP_OUT_DIR, `${outName}.png`);
  await sharp(resizedBuf)
    .extend({
      top: PROP_TRIM_PADDING,
      bottom: PROP_TRIM_PADDING,
      left: PROP_TRIM_PADDING,
      right: PROP_TRIM_PADDING,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log(`[ingest] 소품 → ${outPath}`);
}

async function main() {
  await mkdir(TILESET_OUT_DIR, { recursive: true });
  await mkdir(PROP_OUT_DIR, { recursive: true });

  await buildTileset("오래된 숲 추가.png", FOREST_TILES, path.join(TILESET_OUT_DIR, "intermediate_tiles.png"));
  await buildTileset("폐허유적 추가.png", RUINS_TILES, path.join(TILESET_OUT_DIR, "advanced_tiles.png"));

  await buildBackground("중급사냥터-오래된숲(레이어이미지).png", path.join(TILESET_OUT_DIR, "intermediate_background.png"));
  await buildBackground("폐허유적 배경 추가.png", path.join(TILESET_OUT_DIR, "advanced_background.png"));

  for (const spec of PROPS) {
    await buildProp(spec);
  }

  console.log("[ingest] 완료");
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
