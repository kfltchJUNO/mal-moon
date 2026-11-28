// 자모비(가이드 NPC) 에셋 인제스트 스크립트
// 사용법: npm run ingest-npc-assets
//
// 사전 준비: 이 스크립트만 ffmpeg-static을 필요로 한다(바이너리 포함 패키지, ~80MB).
// 다른 ingest 스크립트들과 달리 package.json에 상시 의존성으로 남겨두지 않았다 — Cloud Build가
// 매 배포마다 devDependencies를 전부 내려받는데(firebase deploy 소스 용량 문제로 한 차례
// 골머리를 앓은 적 있음, CLAUDE.md "배포 전략" 참고) 이 스크립트는 신규 NPC 애니메이션이
// 생길 때만 가끔 실행하는 용도라 상시 비용을 감수할 이유가 없다. 실행 전 한 번:
//   npm install --save-dev ffmpeg-static
//
// data/raw-assets/monsters/요정-자모비.png (정지 이미지)
//   → 마젠타 배경 제거(ingestCharacterAssets.ts와 동일 색조 판별 로직 재사용) →
//     public/assets/npcs/jamobi_idle.png
// data/raw-assets/monsters/자모비-애니메이션.mp4 ("뿅" 등장 연출)
//   → ffmpeg로 앞부분(등장+안정화 구간)만 프레임 추출 → 프레임별 배경 제거 →
//     전체 프레임에 걸친 공통 바운딩박스로 잘라 균일 셀 크기로 정렬 →
//     그리드 스프라이트시트 public/assets/npcs/jamobi_intro_spritesheet.png +
//     프레임 메타데이터 public/assets/npcs/jamobi_intro_spritesheet.json
//     (Phaser this.load.spritesheet()가 바로 쓸 수 있는 frameWidth/frameHeight 포함)
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/monsters");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/npcs");
const TMP_DIR = path.resolve(process.cwd(), ".tmp-jamobi-frames");

const IDLE_SOURCE = path.join(RAW_DIR, "요정-자모비.png");
const ANIM_SOURCE = path.join(RAW_DIR, "자모비-애니메이션.mp4");

// 실측 결과 이 소스들의 "마젠타" 배경은 순정 (255,0,255)가 아니라 (200,25,150) 근처의
// 어두운 자홍색이었다(ingestCharacterAssets.ts와 동일 소스 계열) — 그래서 절대값 임계치
// 대신 "G가 R/B보다 확연히 낮고, R과 B는 서로 비슷한 수준"이라는 색조 패턴으로 판별한다.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

async function removeMagentaToRgba(input: Sharp): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  for (let i = 0; i < data.length; i += channels) {
    if (isMagentaish(data[i], data[i + 1], data[i + 2])) {
      data[i + 3] = 0;
    }
  }
  return { data, width, height };
}

// sharp resize/extend 순서 버그(CLAUDE.md 이미지 파이프라인 백로그 참고) 회피 — trim→resize→extend를
// toBuffer()로 단계 분리해 실행 순서를 강제한다. 중간 단계마다 명시적으로 .png()를 붙여야
// raw 픽셀 버퍼에서 시작한 다음 단계가 포맷을 인식한다.
async function finalizeAndSave(
  data: Buffer,
  width: number,
  height: number,
  outPath: string,
  maxDimension: number,
  trimPadding: number
) {
  const trimmedBuf = await sharp(data, { raw: { width, height, channels: 4 } })
    .trim({ threshold: 10 })
    .png()
    .toBuffer();
  const resizedBuf = await sharp(trimmedBuf)
    .resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  await sharp(resizedBuf)
    .extend({
      top: trimPadding,
      bottom: trimPadding,
      left: trimPadding,
      right: trimPadding,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

const IDLE_MAX_DIMENSION = 256;
const IDLE_TRIM_PADDING = 8;

async function ingestIdleImage() {
  const { data, width, height } = await removeMagentaToRgba(sharp(IDLE_SOURCE));
  const outPath = path.join(OUT_DIR, "jamobi_idle.png");
  await finalizeAndSave(data, width, height, outPath, IDLE_MAX_DIMENSION, IDLE_TRIM_PADDING);
  console.log(`[ingest] 정지 이미지 완료 → ${outPath}`);
}

// "뿅" 등장 연출 구간만 — 원본 10초 클립은 초반 플래시 이후 계속 도는 아이들 루프라
// 전체를 다 쓸 필요가 없다(실측: 0~0.2초 사이에 밝은 플래시로 나타났다가 이후 잔잔한
// 반짝임 루프로 안정화). 등장+안정화가 끝나는 지점까지만 잘라서 1회성 스프라이트시트로 만들고,
// 이후는 TutorialScene이 jamobi_idle.png 정지 이미지로 이어받는다.
const ANIM_DURATION_SEC = 1.5;
const ANIM_FPS = 10;
const CELL_SIZE = 128; // 프레임당 정사각 셀 크기(스프라이트시트 그리드)

async function extractFrames(): Promise<string[]> {
  await rm(TMP_DIR, { recursive: true, force: true });
  await mkdir(TMP_DIR, { recursive: true });

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ffmpegPath = require("ffmpeg-static") as string;
  execFileSync(
    ffmpegPath,
    [
      "-i",
      ANIM_SOURCE,
      "-t",
      String(ANIM_DURATION_SEC),
      "-vf",
      `fps=${ANIM_FPS}`,
      path.join(TMP_DIR, "frame_%03d.png"),
    ],
    { stdio: "ignore" }
  );

  const files = (await readdir(TMP_DIR)).filter((f) => /\.png$/i.test(f)).sort();
  return files.map((f) => path.join(TMP_DIR, f));
}

interface AlphaBbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function computeAlphaBbox(data: Buffer, width: number, height: number): AlphaBbox | null {
  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { minX, minY, maxX, maxY };
}

async function ingestIntroAnimation() {
  const framePaths = await extractFrames();
  if (framePaths.length === 0) {
    console.error("[ingest] 애니메이션 프레임을 하나도 추출하지 못했습니다.");
    return;
  }

  // 1단계: 프레임마다 배경 제거 + 알파 바운딩박스 계산
  const keyed: { data: Buffer; width: number; height: number; bbox: AlphaBbox | null }[] = [];
  for (const framePath of framePaths) {
    const { data, width, height } = await removeMagentaToRgba(sharp(framePath));
    const bbox = computeAlphaBbox(data, width, height);
    keyed.push({ data, width, height, bbox });
  }

  // 2단계: 전체 프레임에 걸친 공통(합집합) 바운딩박스 — 프레임마다 다른 크기로 잘리면
  // 그리드 셀이 어긋나므로, 모든 프레임에서 캐릭터가 절대 잘리지 않는 공통 사각형을 구한다.
  const withBbox = keyed.filter((k): k is typeof k & { bbox: AlphaBbox } => k.bbox !== null);
  if (withBbox.length === 0) {
    console.error("[ingest] 모든 프레임이 투명 처리되어 바운딩박스를 구할 수 없습니다.");
    return;
  }
  const PADDING = 12;
  const unionBox = {
    minX: Math.max(0, Math.min(...withBbox.map((k) => k.bbox.minX)) - PADDING),
    minY: Math.max(0, Math.min(...withBbox.map((k) => k.bbox.minY)) - PADDING),
    maxX: Math.max(...withBbox.map((k) => k.bbox.maxX)) + PADDING,
    maxY: Math.max(...withBbox.map((k) => k.bbox.maxY)) + PADDING,
  };
  const cropWidth = unionBox.maxX - unionBox.minX;
  const cropHeight = unionBox.maxY - unionBox.minY;

  // 3단계: 공통 박스로 자른 뒤 CELL_SIZE 정사각 셀에 맞춰 리사이즈(비율 유지 + 투명 패딩)
  const cellBuffers: Buffer[] = [];
  for (const frame of keyed) {
    const cropped = sharp(frame.data, { raw: { width: frame.width, height: frame.height, channels: 4 } }).extract({
      left: Math.min(unionBox.minX, frame.width - 1),
      top: Math.min(unionBox.minY, frame.height - 1),
      width: Math.min(cropWidth, frame.width - unionBox.minX),
      height: Math.min(cropHeight, frame.height - unionBox.minY),
    });
    const resized = await cropped
      .resize({ width: CELL_SIZE, height: CELL_SIZE, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    cellBuffers.push(resized);
  }

  // 4단계: 정사각 그리드로 합성
  const columns = Math.ceil(Math.sqrt(cellBuffers.length));
  const rows = Math.ceil(cellBuffers.length / columns);
  const sheetWidth = columns * CELL_SIZE;
  const sheetHeight = rows * CELL_SIZE;

  const composite = cellBuffers.map((buf, i) => ({
    input: buf,
    left: (i % columns) * CELL_SIZE,
    top: Math.floor(i / columns) * CELL_SIZE,
  }));

  const outImagePath = path.join(OUT_DIR, "jamobi_intro_spritesheet.png");
  await sharp({
    create: { width: sheetWidth, height: sheetHeight, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composite)
    .png({ compressionLevel: 9 })
    .toFile(outImagePath);

  const meta = {
    frameWidth: CELL_SIZE,
    frameHeight: CELL_SIZE,
    frameCount: cellBuffers.length,
    columns,
    rows,
    fps: ANIM_FPS,
  };
  const outMetaPath = path.join(OUT_DIR, "jamobi_intro_spritesheet.json");
  await writeFile(outMetaPath, JSON.stringify(meta, null, 2), "utf-8");

  await rm(TMP_DIR, { recursive: true, force: true });

  console.log(`[ingest] 등장 애니메이션 완료 → ${outImagePath} (${cellBuffers.length}프레임, ${columns}x${rows} 그리드)`);
  console.log(`[ingest] 메타데이터 → ${outMetaPath}`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  await ingestIdleImage();
  await ingestIntroAnimation();
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
