// 프리셋별 완성형(pre-composited) 캐릭터 이미지 인제스트 스크립트 — 레벨 티어 1/2/3 전부.
// 사용법: npm run ingest-preset-assets
//
// data/raw-assets/characters/new/{성별}{프리셋번호}_{티어}.png (마젠타 배경, 헤어+얼굴+의상 완성형)
//   → 마젠타 배경 제거(ingestCharacterAssets.ts와 동일 색조 판별 로직 재사용) →
//     public/assets/characters/{gender}_preset{1-3}_lv{1-3}.png
//
// 17단계(레이어링 시스템 완전 폐기): 12.11단계에서는 "_3.png"(레벨구간3) 6장만 처리했었다
// (당시엔 outfitTier 1/2에서 여전히 헤어+눈 레이어 합성 방식을 썼음) — 이번 세션에서 raw-assets를
// 다시 확인해보니 "_1.png"/"_2.png"도 이미 같은 세트로 전부 존재했다(18장 전체, 프리셋 제공자가
// 애초에 3개 레벨 티어를 한 번에 넘겼던 것으로 추정, 12.11단계는 이걸 놓치고 lv3만 처리했음).
// 이 스크립트는 그 이전 버전(ingestPresetLv3Assets.ts, 이제 삭제됨)의 로직을 그대로 재사용하되
// 3개 티어 전부를 순회하도록 확장한 것 — 이미지 처리 로직 자체는 변경 없음.
//
// 매핑은 원화 제공자가 밝힌 파일명 규칙(남성1/2/3, 여성1/2/3 = 프리셋 번호)을 그대로 따른다.
// 실제 헤어스타일을 CHARACTER_PRESETS 정의와 대조해본 결과 번호가 정확히 일치하지 않음을
// 12.11단계에서 발견했으나(예: "남성1"의 헤어가 male_1이 아니라 male_2 정의에 더 가까움, 남성
// 승려머리/여성 긴머리 프리셋용 이미지 자체가 세트에 없음), 사용자 확인 결과 파일명 순서를 그대로
// 신뢰하기로 결정했다 — 재매핑하지 않고 "남성N" → male_N, "여성N" → female_N 그대로 저장한다.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/characters/new");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/characters");

// 실측 결과 이 소스들의 "마젠타" 배경은 (189,33,134) 근처의 어두운 자홍색이었다 —
// ingestCharacterAssets.ts/ingestNpcAssets.ts와 동일한 색조 판별 패턴을 그대로 재사용한다.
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

// 원화 좌상단에 다른 캐릭터의 조각(레퍼런스 시트 잔여물)이 살짝 겹쳐 찍혀 있는 경우가 있다 —
// trim()은 전체 불투명 픽셀의 bounding box를 잡으므로 본체와 떨어진 이 작은 조각이 trim 결과를
// 왜곡시킬 수 있다. ingestCharacterAssets.ts의 removeStrayBlobs와 동일하게 연결성분 단위로 나눠
// 전체 픽셀의 1% 미만인 작은 성분만 투명화한다.
const ALPHA_TRANSPARENT_THRESHOLD = 10;
const MIN_COMPONENT_AREA_FRACTION = 0.01;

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

  const minArea = total * MIN_COMPONENT_AREA_FRACTION;
  const keep = areas.map((a) => a >= minArea);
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

// sharp resize/extend 순서 버그(CLAUDE.md 이미지 파이프라인 백로그 참고) 회피 — trim→resize→extend를
// toBuffer()로 단계 분리해 실행 순서를 강제한다.
const MAX_DIMENSION = 256; // 기존 캐릭터 원화 인제스트와 동일 기준(실제 최대 표시 크기 대비 여유)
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

const GENDER_PREFIXES: { prefix: string; outGender: string }[] = [
  { prefix: "남성", outGender: "male" },
  { prefix: "여성", outGender: "female" },
];
const PRESET_NUMBERS = [1, 2, 3];
const TIERS = [1, 2, 3];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const { prefix, outGender } of GENDER_PREFIXES) {
    for (const presetNum of PRESET_NUMBERS) {
      for (const tier of TIERS) {
        const file = `${prefix}${presetNum}_${tier}.png`;
        const srcPath = path.join(RAW_DIR, file);
        const { data, width, height } = await removeMagentaToRgba(sharp(srcPath));
        const removedPixels = removeStrayBlobs(data, width, height, 4);
        if (removedPixels > 0) {
          console.log(`  [stray-blob] ${file}: 잡음 ${removedPixels}px 투명화`);
        }
        const outKey = `${outGender}_preset${presetNum}_lv${tier}`;
        const outPath = path.join(OUT_DIR, `${outKey}.png`);
        await finalizeAndSave(data, width, height, 4, outPath);
        console.log(`[ingest] ${file} → ${outPath}`);
      }
    }
  }
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
