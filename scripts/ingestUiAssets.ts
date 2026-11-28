// UI 아이콘/로고 원본 이미지 인제스트 스크립트
// 사용법: npm run ingest-ui-assets
//
// data/raw-assets/ui/*.png 를 읽어서
//   1) 이미지 전체를 스캔해 마젠타 배경 비율을 측정(ingestTilesetAssets.ts와 동일 판별 로직).
//      일정 비율 이상이면 마젠타 색조 패턴에 해당하는 픽셀만 투명 처리, 아니면 이미 투명한
//      것으로 보고 원본 알파를 그대로 사용
//   2) 투명 여백을 trim하고 웹 배포에 적합한 크기로 리사이즈 + PNG 압축
//      (ingestCharacterAssets.ts의 trim→resize→extend 단계 분리 로직 재사용 —
//      체이닝 시 sharp가 resize를 extend보다 먼저 적용해버리는 순서 버그 회피)
//   3) 원본 파일명 그대로 public/assets/ui/에 저장
//   4) 처리 결과를 data/asset-manifest.json의 "ui" 섹션에 기록(다른 섹션은 건드리지 않음)
import { readdir, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/ui");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/ui");
const MANIFEST_PATH = path.resolve(process.cwd(), "data/asset-manifest.json");

// ingestTilesetAssets.ts와 동일 — 이 소스들의 "마젠타" 배경은 순정 (255,0,255)가 아니라
// 어두운 자홍색 계열이라, 절대값 임계치 대신 "G가 R/B보다 확연히 낮고 R≈B"라는 색조
// 패턴으로 판별한다. 배경 유무 판별(있는지 없는지)에만 쓰고, 실제 제거는 아래 soft key로 한다.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

const MAGENTA_RATIO_THRESHOLD = 0.005;

// 로고류는 은은한 발광 효과(아이콘 주변 글로우)가 배경과 안티에일리어싱으로 블렌딩돼 있어서,
// isMagentaish의 이진 판별(자홍색이냐 아니냐)만 쓰면 "완전 자홍"과 "완전 전경" 사이의
// 블렌딩 구간이 정확히 어느 쪽에도 안 걸려 핑크색 테두리(fringe)로 남는다.
//
// 단순 "기준 자홍색으로부터의 RGB 유클리드 거리"로 소프트 알파를 매기면 나무/돌 같은
// 어두운 갈색·회색 톤이 우연히 자홍색과 거리가 가까워서 같이 반투명해져버린다(실측 확인됨).
// 그래서 isMagentaish와 같은 "방향성" 신호(G가 R/B보다 확연히 낮다)를 그대로 재사용하되,
// 이진 판정 대신 초과분(r-g)을 연속값으로 램프시킨다. 나무/돌은 b<g(어두운 순서가
// R>G>B로 단조 감소)라 b-g가 뚜렷이 음수라서 게이트에서 걸러지고, 자홍-글로우 블렌딩
// 구간은 b-g가 0 근처(양수 쪽)라 게이트를 통과해 정상적으로 반투명 램프를 탄다.
const MAGENTA_GATE_SLACK = -10; // b - g가 이 값 이상이면 "자홍 영향권"으로 간주
const RAMP_LOW = 20; // r-g가 이 값 이하면 자홍 영향 없음(완전 불투명 유지)
const RAMP_HIGH = 100; // r-g가 이 값 이상이면 완전 투명
const DESPILL_STRENGTH = 0.6; // 반투명 구간 픽셀에서 자홍/핑크 성분을 얼마나 빼낼지(0~1)

function softKeyInPlace(data: Buffer, channels: number) {
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const gated = b - g >= MAGENTA_GATE_SLACK;
    const score = gated ? Math.max(r - g, 0) : 0;
    const t = 1 - Math.max(0, Math.min(1, (score - RAMP_LOW) / (RAMP_HIGH - RAMP_LOW)));

    data[i + 3] = Math.round(data[i + 3] * t);

    // 디스필: 반투명해질수록(t가 낮을수록) R/B에 남은 자홍/핑크 성분을 같이 빼내서
    // 테두리 픽셀이 배경 위에서 핑크빛으로 뜨는 걸 줄인다. 나무/돌은 score=0(t=1)이라
    // 이 보정이 아예 적용되지 않는다.
    const despill = score * (1 - t) * DESPILL_STRENGTH;
    data[i] = Math.max(0, r - despill);
    data[i + 2] = Math.max(0, b - despill);
  }
}

// 로고/배너류는 텍스트를 대체하는 UI 요소라 실제 표시 크기가 작다(타이틀 로고 CSS 폭
// 320~400px 수준). 레티나 여유를 둬도 800이면 충분 — 캐릭터/몬스터 256보다 크게 잡은 건
// 이쪽은 폭이 넓은 가로형 배너라 세로 기준 256으로 맞추면 폭이 과하게 눌릴 수 있어서다.
const MAX_DIMENSION = 800;
const TRIM_PADDING = 8;

async function finalizeAndSave(image: Sharp, outPath: string) {
  const trimmedBuf = await image.trim({ threshold: 10 }).png().toBuffer();
  const resizedBuf = await sharp(trimmedBuf)
    .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  await sharp(resizedBuf)
    .extend({
      top: TRIM_PADDING,
      bottom: TRIM_PADDING,
      left: TRIM_PADDING,
      right: TRIM_PADDING,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

interface ManifestEntry {
  file: string;
  sourceFile: string;
  background: "magenta-keyed" | "already-transparent";
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const files = (await readdir(RAW_DIR)).filter((f) => /\.png$/i.test(f));
  if (files.length === 0) {
    console.error(`[ingest] ${RAW_DIR}에 png 파일이 없습니다.`);
    process.exit(1);
  }

  const manifest: ManifestEntry[] = [];

  for (const file of files) {
    const srcPath = path.join(RAW_DIR, file);
    const outPath = path.join(OUT_DIR, file);

    const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const totalPixels = width * height;

    let magentaCount = 0;
    for (let i = 0; i < data.length; i += channels) {
      if (isMagentaish(data[i], data[i + 1], data[i + 2])) magentaCount++;
    }
    const hasMagentaBackground = magentaCount / totalPixels >= MAGENTA_RATIO_THRESHOLD;

    let backgroundLabel: ManifestEntry["background"];

    if (!hasMagentaBackground) {
      await finalizeAndSave(sharp(srcPath), outPath);
      backgroundLabel = "already-transparent";
    } else {
      softKeyInPlace(data, channels);
      await finalizeAndSave(sharp(data, { raw: { width, height, channels: 4 } }), outPath);
      backgroundLabel = "magenta-keyed";
    }

    manifest.push({ file, sourceFile: file, background: backgroundLabel });
    console.log(`[ingest] 처리 완료: ${file} (${backgroundLabel})`);
  }

  let existing: Record<string, unknown> = {};
  try {
    existing = JSON.parse(await readFile(MANIFEST_PATH, "utf-8"));
  } catch {
    // 파일이 없으면 새로 만든다
  }

  await writeFile(
    MANIFEST_PATH,
    JSON.stringify(
      {
        ...existing,
        generatedAt: new Date().toISOString(),
        ui: manifest,
      },
      null,
      2
    ),
    "utf-8"
  );

  console.log(`\n[ingest] 완료: ${manifest.length}개 이미지 처리 → ${OUT_DIR}`);
  console.log(`[ingest] 매니페스트 갱신: ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
