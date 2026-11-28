// 대형 붓 무기 등급별 완성 이미지(4종) 인제스트 스크립트
// 사용법: npm run ingest-weapon-assets
//
// data/raw-assets/weapon/대형붓_{등급}.png (4종) → 배경 제거 → public/assets/weapons/brush_{rarity}.png
// ingestMonsterVariantAssets.ts와 동일한 소프트 알파 램프+디스필 크로마키 로직 재사용
// (자산 소스가 캐릭터/커먼몹과 동일한 마젠타 배경 계열 — 무거운 rembg AI 파이프라인 불필요).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/weapon");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/weapons");
const MANIFEST_PATH = path.resolve(process.cwd(), "data/asset-manifest.json");

// CLAUDE.md "무기 컨셉: 대형 붓" 등급별 디테일 표와 1:1 대응 — rarity는 EquipmentRarity 값 그대로.
const WEAPON_MAP: { sourceFile: string; rarity: string }[] = [
  { sourceFile: "대형붓_커먼.png", rarity: "common" },
  { sourceFile: "대형붓_레어.png", rarity: "rare" },
  { sourceFile: "대형붓_에픽.png", rarity: "epic" },
  { sourceFile: "대형붓_레전더리.png", rarity: "legendary" },
];

// ingestMonsterVariantAssets.ts와 동일 — 방향성 색조 신호로 마젠타 배경 유무를 1차 판별.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

const MAGENTA_GATE_SLACK = -10;
const RAMP_LOW = 20;
const RAMP_HIGH = 100;
const DESPILL_STRENGTH = 0.6;

function softKeyInPlace(data: Buffer, channels: number) {
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const gated = b - g >= MAGENTA_GATE_SLACK;
    const score = gated ? Math.max(r - g, 0) : 0;
    const t = 1 - Math.max(0, Math.min(1, (score - RAMP_LOW) / (RAMP_HIGH - RAMP_LOW)));

    data[i + 3] = Math.round(data[i + 3] * t);

    const despill = score * (1 - t) * DESPILL_STRENGTH;
    data[i] = Math.max(0, r - despill);
    data[i + 2] = Math.max(0, b - despill);
  }
}

// 무기 아이콘은 전투 화면에서 손에 든 크기로 표시돼야 해서(BattleScene 플레이어 아바타 높이
// 150px보다 작게), 커먼몹(256px)보다 낮은 상한을 쓴다 — InventoryPanel/EquipmentPanel 아이콘(32px
// 표시)에도 충분히 크고, 배포 용량도 절약(과거 "배포 전략" 섹션 교훈과 동일 원칙).
const MAX_DIMENSION = 200;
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

async function processMagentaSource(srcPath: string, outPath: string) {
  const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const totalPixels = width * height;

  let magentaCount = 0;
  for (let i = 0; i < data.length; i += channels) {
    if (isMagentaish(data[i], data[i + 1], data[i + 2])) magentaCount++;
  }
  const hasMagentaBackground = magentaCount / totalPixels >= 0.005;

  if (!hasMagentaBackground) {
    await finalizeAndSave(sharp(srcPath), outPath);
    return "already-transparent";
  }

  softKeyInPlace(data, channels);
  await finalizeAndSave(sharp(data, { raw: { width, height, channels: 4 } }), outPath);
  return "magenta-keyed";
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const manifest: { file: string; sourceFile: string; rarity: string; background: string }[] = [];
  for (const entry of WEAPON_MAP) {
    const srcPath = path.join(RAW_DIR, entry.sourceFile);
    const outFile = `brush_${entry.rarity}.png`;
    const outPath = path.join(OUT_DIR, outFile);
    const background = await processMagentaSource(srcPath, outPath);
    manifest.push({ file: outFile, sourceFile: entry.sourceFile, rarity: entry.rarity, background });
    console.log(`[ingest] 무기 완료: ${entry.sourceFile} → ${outFile} (${entry.rarity}, ${background})`);
  }

  let existing: Record<string, unknown> = {};
  try {
    existing = JSON.parse(await readFile(MANIFEST_PATH, "utf-8"));
  } catch {
    // 파일이 없으면 새로 만든다
  }

  await writeFile(
    MANIFEST_PATH,
    JSON.stringify({ ...existing, generatedAt: new Date().toISOString(), weapons: manifest }, null, 2),
    "utf-8"
  );

  console.log(`\n[ingest] 완료: 무기 ${manifest.length}개 → ${OUT_DIR}`);
  console.log(`[ingest] 매니페스트 갱신: ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
