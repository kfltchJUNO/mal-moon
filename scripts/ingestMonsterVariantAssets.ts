// 커먼몹(파생 몬스터) + 먹물방울(미니몹) 이미지 인제스트 스크립트
// 사용법: npm run ingest-monster-variants
//
// ingest_monster_assets.py(네임드 몬스터)는 배경이 그라데이션/체크무늬라 rembg AI 모델이
// 필요했지만, 이 두 카테고리는 실측 결과 캐릭터/UI 에셋과 동일한 단색 마젠타 배경이라
// 무거운 AI 파이프라인 없이 가벼운 sharp 크로마키만으로 충분하다 — 그래서 Python
// rembg 스크립트를 확장하는 대신 ingestUiAssets.ts와 같은 계열의 TS 스크립트로 분리했다.
// (자모비 등장 애니메이션에서처럼 은은한 발광 효과가 배경과 블렌딩되는 경우가 있어,
// 단순 이진 판별 대신 ingestUiAssets.ts에서 검증된 소프트 알파 램프+디스필 로직을 재사용한다.)
//
// data/raw-assets/monsters/커먼-*.png (6종) → 배경 제거 → public/assets/monsters/monster_common_{slug}.png
// data/raw-assets/monsters/먹물방울(*).png (4종) → 배경 제거 → public/assets/monsters/ink_droplet_{tier}.png
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/monsters");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/monsters");
const MANIFEST_PATH = path.resolve(process.cwd(), "data/asset-manifest.json");

// 커먼몹 6종 — 어느 네임드 몬스터 계열의 "축소판"인지는 CLAUDE.md "사냥터별 몬스터" 목록과
// ingest_monster_assets.py의 MONSTER_NAME_SLUGS를 그대로 따른다(슬러그 재사용으로 계열 일관성 유지).
// name은 QuickBattlePanel 등 UI에 표시할 확정된 한글 표시명.
const COMMON_MONSTER_MAP: { sourceFile: string; slug: string; name: string; namedFamily: string }[] = [
  { sourceFile: "커먼-토끼.png", slug: "ttejaengi_daltokki", name: "토끼", namedFamily: "떼쟁이 달토끼" },
  { sourceFile: "커먼-요괴.png", slug: "saenaegi_dokkaebi", name: "요괴", namedFamily: "새내기 도깨비" },
  { sourceFile: "커먼-여우.png", slug: "gilireun_gumiho", name: "여우", namedFamily: "길잃은 구미호" },
  { sourceFile: "커먼-허수아비.png", slug: "jangnankkureogi_jangseung", name: "허수아비", namedFamily: "장난꾸러기 장승" },
  { sourceFile: "커먼-유령.png", slug: "gaeeureun_jeoseungsaja", name: "유령", namedFamily: "게으른 저승사자" },
  { sourceFile: "커먼-바위정령.png", slug: "bawi_sansillyeong", name: "바위정령", namedFamily: "바위 산신령" },
];

// 먹물방울 4종 — 자모 티어(JamoTier)와 1:1 매핑
const INK_DROPLET_MAP: { sourceFile: string; tier: string }[] = [
  { sourceFile: "먹물방울(초급).png", tier: "beginner" },
  { sourceFile: "먹물방울(중급).png", tier: "intermediate" },
  { sourceFile: "먹물방울(고급).png", tier: "advanced" },
  { sourceFile: "먹물방울(최상급).png", tier: "topTier" },
];

// ingestUiAssets.ts와 동일 — 방향성 색조 신호(G가 R/B보다 확연히 낮다)로 배경 유무를 1차 판별.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

// ingestUiAssets.ts에서 검증된 소프트 키 — 나무/돌 같은 어두운 갈색·회색 톤이 우연히
// 자홍색과 유클리드 거리가 가까워 같이 반투명해지는 문제를 피하려고, "b-g가 음수면(어두운
// 순서가 R>G>B로 단조 감소) 무조건 불투명" 게이트를 걸고 r-g 초과분만 연속값으로 램프한다.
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

const MAX_DIMENSION = 256;
const TRIM_PADDING = 12;

// sharp resize/extend 순서 버그 회피(다른 ingest 스크립트들과 동일 패턴) — trim→resize→extend를
// toBuffer()로 단계 분리, raw 픽셀 버퍼 경로는 중간 단계마다 명시적으로 .png() 인코딩.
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

  const commonManifest: { file: string; sourceFile: string; slug: string; name: string; background: string }[] = [];
  for (const entry of COMMON_MONSTER_MAP) {
    const srcPath = path.join(RAW_DIR, entry.sourceFile);
    const outFile = `monster_common_${entry.slug}.png`;
    const outPath = path.join(OUT_DIR, outFile);
    const background = await processMagentaSource(srcPath, outPath);
    commonManifest.push({ file: outFile, sourceFile: entry.sourceFile, slug: entry.slug, name: entry.name, background });
    console.log(`[ingest] 커먼몹 완료: ${entry.sourceFile} → ${outFile} (${entry.name}, ${background})`);
  }

  const dropletManifest: { file: string; sourceFile: string; tier: string; background: string }[] = [];
  for (const entry of INK_DROPLET_MAP) {
    const srcPath = path.join(RAW_DIR, entry.sourceFile);
    const outFile = `ink_droplet_${entry.tier}.png`;
    const outPath = path.join(OUT_DIR, outFile);
    const background = await processMagentaSource(srcPath, outPath);
    dropletManifest.push({ file: outFile, sourceFile: entry.sourceFile, tier: entry.tier, background });
    console.log(`[ingest] 먹물방울 완료: ${entry.sourceFile} → ${outFile} (${entry.tier}, ${background})`);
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
        commonMonsters: commonManifest,
        inkDroplets: dropletManifest,
      },
      null,
      2
    ),
    "utf-8"
  );

  console.log(`\n[ingest] 완료: 커먼몹 ${commonManifest.length}개 + 먹물방울 ${dropletManifest.length}개 → ${OUT_DIR}`);
  console.log(`[ingest] 매니페스트 갱신: ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
