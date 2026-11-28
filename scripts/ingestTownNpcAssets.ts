// 첫마을 NPC 3종(방물장수/서당 훈장님/옛이야기 할머니) 초상 인제스트 스크립트
// 사용법: npm run ingest-town-npc-assets
//
// data/raw-assets/npc/NPC {보따리|글월선생|옛이야기 할머니}.png (마젠타 배경)
//   → 마젠타 배경 제거(ingestNpcAssets.ts/ingestCharacterAssets.ts와 동일 색조 판별 로직 재사용) →
//     public/assets/npcs/npc_{peddler|teacher|storyteller_grandma}.png
//
// 8단계 이후 계속 색상 원 placeholder였던 TownScene의 NPC 3종을 실제 초상 이미지로 교체하는 자산.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/npc");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/npcs");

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

// 원화 좌상단에 다른 캐릭터의 조각(레퍼런스 시트 잔여물)이 겹쳐 찍혀 있다. 실측 결과 이 3장은
// 항상 정확히 "본체 하나(전체의 절반 안팎) + 잔여물 하나(전체의 2% 안팎)" 두 덩어리로만
// 나뉘어서(ingestCharacterAssets.ts의 헤어/눈 워터마크처럼 여러 개의 작은 잡음이 아님),
// 절대 면적 임계값(예: 1%)보다 "가장 큰 컴포넌트만 남긴다"는 상대 기준이 더 안전하다 — 잔여물이
// 어쩌다 조금 더 크게 찍혀도 본체보다는 항상 작기 때문. NPC 초상은 항상 캐릭터 하나만 그려진
// 통짜 실루엣이라(눈처럼 좌우로 분리된 형태가 아님) 이 방식을 써도 본체가 잘릴 위험이 없다.
const ALPHA_TRANSPARENT_THRESHOLD = 10;

function removeStrayBlobs(data: Buffer, width: number, height: number, channels: number): number {
  const total = width * height;
  const labels = new Int32Array(total).fill(-1);
  const areas: number[] = [];
  const stack = new Int32Array(total);
  const alphaAt = (idx: number) => data[idx * channels + 3];

  for (let start = 0; start < total; start++) {
    if (labels[start] !== -1 || alphaAt(start) < ALPHA_TRANSPARENT_THRESHOLD) continue;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = areas.length;
    let area = 0;
    while (sp > 0) {
      const idx = stack[--sp];
      area++;
      const x = idx % width;
      const y = (idx / width) | 0;
      if (x > 0) {
        const n = idx - 1;
        if (labels[n] === -1 && alphaAt(n) >= ALPHA_TRANSPARENT_THRESHOLD) {
          labels[n] = areas.length;
          stack[sp++] = n;
        }
      }
      if (x < width - 1) {
        const n = idx + 1;
        if (labels[n] === -1 && alphaAt(n) >= ALPHA_TRANSPARENT_THRESHOLD) {
          labels[n] = areas.length;
          stack[sp++] = n;
        }
      }
      if (y > 0) {
        const n = idx - width;
        if (labels[n] === -1 && alphaAt(n) >= ALPHA_TRANSPARENT_THRESHOLD) {
          labels[n] = areas.length;
          stack[sp++] = n;
        }
      }
      if (y < height - 1) {
        const n = idx + width;
        if (labels[n] === -1 && alphaAt(n) >= ALPHA_TRANSPARENT_THRESHOLD) {
          labels[n] = areas.length;
          stack[sp++] = n;
        }
      }
    }
    areas.push(area);
  }

  const largestArea = Math.max(0, ...areas);
  const keep = areas.map((a) => a === largestArea);
  let removedPixels = 0;
  for (let i = 0; i < total; i++) {
    const label = labels[i];
    if (label >= 0 && !keep[label]) {
      data[i * channels + 3] = 0;
      removedPixels++;
    }
  }
  return removedPixels;
}

const MAX_DIMENSION = 256; // DialoguePanel 초상 표시 크기(110px) 대비 여유 — jamobi_idle.png와 동일 기준
const TRIM_PADDING = 12;

async function finalizeAndSave(data: Buffer, width: number, height: number, channels: 4, outPath: string) {
  const trimmedBuf = await sharp(data, { raw: { width, height, channels } })
    .trim({ threshold: 10 })
    .png()
    .toBuffer();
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

const SOURCES: { file: string; outKey: string }[] = [
  { file: "NPC 보따리.png", outKey: "npc_peddler" }, // 방물장수
  { file: "NPC 글월선생.png", outKey: "npc_teacher" }, // 서당 훈장님
  { file: "NPC 옛이야기 할머니.png", outKey: "npc_storyteller_grandma" }, // 옛이야기 할머니
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const { file, outKey } of SOURCES) {
    const srcPath = path.join(RAW_DIR, file);
    const { data, width, height } = await removeMagentaToRgba(sharp(srcPath));
    const removedPixels = removeStrayBlobs(data, width, height, 4);
    if (removedPixels > 0) {
      console.log(`  [stray-blob] ${file}: 잡음 ${removedPixels}px 투명화`);
    }
    const outPath = path.join(OUT_DIR, `${outKey}.png`);
    await finalizeAndSave(data, width, height, 4, outPath);
    console.log(`[ingest] ${file} → ${outPath}`);
  }
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
