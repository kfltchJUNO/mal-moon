// 마을/사냥터 타일셋 원본 이미지 인제스트 스크립트
// 사용법: npm run ingest-tileset-assets
//
// data/raw-assets/map/*.png 를 읽어서
//   1) 이미지 전체를 스캔해 마젠타 배경 비율을 측정. 일정 비율 이상이면 "타일셋"으로 보고
//      마젠타 색조 패턴에 해당하는 픽셀만 전부 투명 처리(타일 사이 격자 경계까지 포함,
//      타일 내부 색상은 패턴에 안 걸리므로 그대로 남는다). 마젠타가 거의 없으면(하늘/원경
//      패럴랙스 레이어 등 배경 자체가 콘텐츠인 이미지) 원본을 그대로 복사만 한다.
//   2) 캐릭터 인제스트 스크립트와 달리 trim/resize는 하지 않는다 — 타일셋은 Tiled 에디터가
//      원본 픽셀 그리드(타일 크기·개수)를 그대로 기준 삼아 불러오므로, 자르거나 축소하면
//      그리드 정렬이 깨진다. PNG 압축만 최대로 적용.
//   3) 원본 파일명 그대로 public/assets/tilesets/에 저장(캐릭터처럼 표준화된 명명 규칙이
//      따로 없고, 원본 파일명 자체가 이미 마을/사냥터를 식별하는 이름이라 그대로 유지)
//   4) 처리 결과를 data/asset-manifest.json의 "tilesets" 섹션에 기록(다른 섹션은 건드리지 않음)
import { readdir, mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/map");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/tilesets");
const MANIFEST_PATH = path.resolve(process.cwd(), "data/asset-manifest.json");

// ingestCharacterAssets.ts의 판별 로직과 동일 — 이 소스들의 "마젠타" 배경은 순정
// (255,0,255)가 아니라 어두운 자홍색 계열이라, 절대값 임계치 대신 "G가 R/B보다 확연히
// 낮고 R≈B"라는 색조 패턴으로 판별한다.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

// 타일셋은 캐릭터와 달리 "배경이 이미지 대부분을 차지"하는 게 아니라 타일 사이 여백
// 정도만 마젠타인 경우가 많아서, 코너 샘플링 대신 전체 픽셀을 스캔해 비율로 판별한다.
// 이 비율 이상이면 실수로 낀 마젠타 픽셀 몇 개가 아니라 진짜 배경으로 간주.
const MAGENTA_RATIO_THRESHOLD = 0.005;

interface ManifestEntry {
  file: string;
  sourceFile: string;
  width: number;
  height: number;
  background: "magenta-keyed" | "no-magenta-passthrough";
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const files = (await readdir(RAW_DIR)).filter((f) => /\.png$/i.test(f));
  if (files.length === 0) {
    console.error(`[ingest] ${RAW_DIR}에 png 파일이 없습니다.`);
    process.exit(1);
  }

  const manifest: ManifestEntry[] = [];
  const passthroughFiles: string[] = [];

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

    if (!hasMagentaBackground) {
      // 하늘/원경 패럴랙스 레이어 등 배경 자체가 콘텐츠인 이미지 — 손대지 않고 그대로 복사
      await copyFile(srcPath, outPath);
      passthroughFiles.push(file);
      manifest.push({ file, sourceFile: file, width, height, background: "no-magenta-passthrough" });
      continue;
    }

    // 타일 내부 색상은 이 패턴에 안 걸리므로, 전체를 훑어도 배경(마젠타 여백 + 타일 사이
    // 격자 경계)만 투명해지고 타일 그림 자체는 그대로 남는다.
    for (let i = 0; i < data.length; i += channels) {
      if (isMagentaish(data[i], data[i + 1], data[i + 2])) {
        data[i + 3] = 0;
      }
    }

    await sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(outPath);
    manifest.push({ file, sourceFile: file, width, height, background: "magenta-keyed" });
  }

  // 캐릭터/몬스터 인제스트 스크립트가 쓰는 "characters"/"monsters" 섹션은 건드리지 않도록
  // 기존 매니페스트를 읽어 병합한다.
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
        tilesets: manifest,
      },
      null,
      2
    ),
    "utf-8"
  );

  console.log(`[ingest] 완료: ${manifest.length}개 이미지 처리 → ${OUT_DIR}`);
  console.log(`[ingest] 매니페스트 갱신: ${MANIFEST_PATH}`);

  if (passthroughFiles.length > 0) {
    console.log(`\n[ingest] 마젠타 미검출 — 원본 그대로 복사(배경 자체가 콘텐츠인 이미지로 판단) ${passthroughFiles.length}건:`);
    passthroughFiles.forEach((f) => console.log(`  - ${f}`));
  }
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
