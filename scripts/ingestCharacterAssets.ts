// 캐릭터 커스터마이징 원본 이미지 인제스트 스크립트
// 사용법: npm run ingest-assets
//
// data/raw-assets/characters/*.png (한글 파일명, 마젠타/회색/이미 투명한 배경 등)를 읽어서
//   1) 배경이 마젠타/회색이면 크로마키로 투명화, 이미 투명하면 그대로 통과
//   2) 투명 영역을 trim하고 웹 배포에 적합한 크기로 리사이즈 + PNG 압축
//   3) 표준 영문 파일명으로 public/assets/characters/에 저장
//   4) 추출한 속성을 data/asset-manifest.json에 기록
//   5) 파일명 파싱에 실패했거나 배경 판별이 애매한 파일은 콘솔에 목록으로 보고
//
// sharp만 쓰고 Firebase에는 손대지 않는다 — 이미지 처리만 하는 오프라인 스크립트.
import { readdir, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

// 캐릭터 베이스 파츠(눈/머리/기본복장/베이직)는 data/raw-assets/characters/에 있고,
// 레벨별 복장(손/발 포함된 신규 버전)은 별도로 data/raw-assets/clothes/에 들어온다 —
// 폴더는 분리돼 있지만 배경 제거/trim/resize 파이프라인은 완전히 동일해서 같은
// 스크립트가 두 폴더를 모두 스캔하고 하나의 매니페스트로 합친다.
const RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/characters");
const OUTFIT_RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/clothes");
// 실제 레이어 합성용 헤어/눈 8종(남4/여4)씩 신규 — "남성 기본눈2" 같은 기존 characters/ 폴더의
// 구형 부분 세트(성별당 2~3종)는 이 폴더로 완전히 대체되어 data/raw-assets/characters/_deprecated_partial_hair_eyes/로
// 옮겨졌다(파일명이 male_hair_01.png 등으로 겹쳐서 그대로 두면 처리 순서에 따라 결과가 달라짐).
const HAIR_RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/hair");
const EYE_RAW_DIR = path.resolve(process.cwd(), "data/raw-assets/eyes");
const OUT_DIR = path.resolve(process.cwd(), "public/assets/characters");
const MANIFEST_PATH = path.resolve(process.cwd(), "data/asset-manifest.json");

type Gender = "male" | "female";
type AssetType = "eye" | "hair" | "clothes" | "body" | "outfit";
type Direction = "front" | "back" | "left" | "right" | "all" | null;
type Pose = "idle" | "walk" | "sheet" | null;

interface ParsedAsset {
  sourceFile: string;
  sourceDir: string; // RAW_DIR 또는 OUTFIT_RAW_DIR — 실제 파일을 찾을 폴더
  preCleaned: boolean; // "배경제거_" 접두어가 붙어 있던 파일인지
  gender: Gender;
  assetType: AssetType;
  variant: number | null; // eye/hair/outfit 전용
  direction: Direction;
  pose: Pose;
}

interface ParseFailure {
  sourceFile: string;
  reason: string;
}

interface ManifestEntry {
  file: string;
  gender: Gender;
  assetType: AssetType;
  variant: number | null;
  direction: Direction;
  pose: Pose;
  sourceFile: string;
  background: "already-transparent" | "magenta-keyed" | "gray-keyed";
}

const GENDER_MAP: Record<string, Gender> = { 남성: "male", 여성: "female" };
const DIRECTION_MAP: Record<string, Exclude<Direction, null>> = {
  정면: "front",
  뒤: "back",
  좌측: "left",
  우측: "right",
};

// hair/eyes 폴더는 "남자-더벅머리.png"처럼 캐주얼한 성별 토큰(남성/여성이 아니라 남자/여자)에
// 하이픈 구분자를 쓴다. 기존 characters/clothes 폴더의 "남성 복장1" 패턴과는 다른 소스라 별도 맵.
const CASUAL_GENDER_MAP: Record<string, Gender> = { 남자: "male", 여자: "female" };

// 스타일 이름 자체가 파일명이라(번호가 없음) variant 번호를 이 순서로 고정 배정한다.
// 이 순서는 표준 파일명(male_hair_01.png 등)과 캐릭터 생성 화면 버튼 순서를 그대로 결정하므로
// data/raw-assets/hair, eyes의 실제 8+8개 파일과 반드시 일치해야 한다(개수가 안 맞으면 검증 단계에서 걸러짐).
const HAIR_STYLE_ORDER: Record<Gender, string[]> = {
  male: ["더벅머리", "땋은머리", "상투머리", "승려풍"],
  female: ["긴머리", "단발", "양갈래", "쪽머리"],
};
const EYE_STYLE_ORDER: Record<Gender, string[]> = {
  male: ["기본", "자신감", "장난기", "졸린눈"],
  female: ["기본", "날카로운", "졸린눈", "초롱"],
};

// 파일명 패턴이 실제 데이터에서 100% 일관되진 않음(예: "좌측-걷기" vs "좌측걷기" 하이픈 유무,
// 여성 파일에만 있는 "정면걷기") — 그래서 걷기 표기는 하이픈 유무 둘 다 허용하고 방향 토큰만 추출한다.
function parseFileName(fileName: string, sourceDir: string): ParsedAsset | ParseFailure {
  const base = fileName.replace(/\.png$/i, "");

  const preCleanedMatch = base.match(/^배경제거_(.+)$/);
  const preCleaned = !!preCleanedMatch;
  const withoutPrefix = preCleanedMatch ? preCleanedMatch[1] : base;

  const genderMatch = withoutPrefix.match(/^(남성|여성)\s*(.+)$/);
  if (!genderMatch) {
    return { sourceFile: fileName, reason: "성별(남성/여성) 접두어를 찾을 수 없음" };
  }
  const gender = GENDER_MAP[genderMatch[1]];
  const rest = genderMatch[2].trim();

  const eyeMatch = rest.match(/^기본눈(\d*)$/);
  if (eyeMatch) {
    return {
      sourceFile: fileName,
      sourceDir,
      preCleaned,
      gender,
      assetType: "eye",
      variant: eyeMatch[1] ? Number(eyeMatch[1]) : 1,
      direction: null,
      pose: null,
    };
  }

  const hairMatch = rest.match(/^기본머리(\d*)$/);
  if (hairMatch) {
    return {
      sourceFile: fileName,
      sourceDir,
      preCleaned,
      gender,
      assetType: "hair",
      variant: hairMatch[1] ? Number(hairMatch[1]) : 1,
      direction: null,
      pose: null,
    };
  }

  // 레벨별 복장(손/발 포함, data/raw-assets/clothes/) — "남성 복장1", "여성 복장3" 형태.
  // 숫자가 낮을수록 소박한 복장(Lv1~4 구간), 높을수록 화려한 복장(Lv10~14 구간)이지만
  // 지금은 원화 3종(1/2/3)만 있어서 파일명 숫자를 그대로 outfit 레벨 접미사로 쓴다.
  const outfitMatch = rest.match(/^복장(\d+)$/);
  if (outfitMatch) {
    return {
      sourceFile: fileName,
      sourceDir,
      preCleaned,
      gender,
      assetType: "outfit",
      variant: Number(outfitMatch[1]),
      direction: null,
      pose: null,
    };
  }

  const clothesMatch = rest.match(/^기본복장(?:\((.+)\))?$/);
  if (clothesMatch) {
    const paren = clothesMatch[1]; // 예: "우측-걷기", "정면걷기", "좌측", "뒤" 또는 undefined
    if (!paren) {
      return {
        sourceFile: fileName,
        sourceDir,
        preCleaned,
        gender,
        assetType: "clothes",
        variant: null,
        direction: "front",
        pose: "idle",
      };
    }
    const isWalk = paren.includes("걷기");
    const directionToken = paren.replace(/-?걷기/, "").trim();
    const direction = directionToken === "" ? "front" : DIRECTION_MAP[directionToken];
    if (!direction) {
      return { sourceFile: fileName, reason: `복장 방향 토큰을 인식할 수 없음: "${paren}"` };
    }
    return {
      sourceFile: fileName,
      sourceDir,
      preCleaned,
      gender,
      assetType: "clothes",
      variant: null,
      direction,
      pose: isWalk ? "walk" : "idle",
    };
  }

  const bodyMatch = rest.match(/^베이직(?:\((.+)\))?$/);
  if (bodyMatch) {
    // "베이직(앞뒤좌우)" — 4방향이 한 시트에 합쳐진 레퍼런스 이미지. 개별 방향으로 자르지 않고
    // 시트 그대로 저장한다(슬라이싱은 요청 범위 밖).
    return {
      sourceFile: fileName,
      sourceDir,
      preCleaned,
      gender,
      assetType: "body",
      variant: null,
      direction: "all",
      pose: "sheet",
    };
  }

  return { sourceFile: fileName, reason: `알 수 없는 에셋 타입: "${rest}"` };
}

// hair/eyes 폴더 전용: "{남자|여자}-{스타일명}.png" 패턴. 기존 parseFileName의 정규표현식
// 디스패처와 별개 함수로 둔 이유는 성별 토큰(남자/여자 vs 남성/여성)과 구분자(하이픈 vs 공백)가
// 달라서 억지로 하나의 정규식에 합치기보다 폴더별로 단순한 전용 파서를 쓰는 게 더 명확하기 때문.
function parseHairOrEyeFileName(
  fileName: string,
  sourceDir: string,
  assetType: "hair" | "eye",
  styleOrder: Record<Gender, string[]>
): ParsedAsset | ParseFailure {
  const base = fileName.replace(/\.png$/i, "");
  const match = base.match(/^(남자|여자)-(.+)$/);
  if (!match) {
    return { sourceFile: fileName, reason: `"{남자|여자}-스타일명" 패턴을 찾을 수 없음` };
  }
  const gender = CASUAL_GENDER_MAP[match[1]];
  const styleName = match[2].trim();
  const variant = styleOrder[gender].indexOf(styleName);
  if (variant === -1) {
    return {
      sourceFile: fileName,
      reason: `알 수 없는 스타일명: "${styleName}" (${gender} 목록: ${styleOrder[gender].join(", ")})`,
    };
  }
  return {
    sourceFile: fileName,
    sourceDir,
    preCleaned: false,
    gender,
    assetType,
    variant: variant + 1,
    direction: null,
    pose: null,
  };
}

function isParseFailure(x: ParsedAsset | ParseFailure): x is ParseFailure {
  return "reason" in x;
}

function identityKey(a: ParsedAsset): string {
  return [a.gender, a.assetType, a.variant ?? "-", a.direction ?? "-", a.pose ?? "-"].join("|");
}

function standardFileName(a: ParsedAsset): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (a.assetType) {
    case "eye":
      return `${a.gender}_eye_${pad(a.variant ?? 1)}.png`;
    case "hair":
      return `${a.gender}_hair_${pad(a.variant ?? 1)}.png`;
    case "clothes":
      return a.pose === "walk"
        ? `${a.gender}_clothes_walk_${a.direction}.png`
        : `${a.gender}_clothes_${a.direction}.png`;
    case "body":
      return `${a.gender}_body_sheet.png`;
    case "outfit":
      return `${a.gender}_outfit_lv${a.variant}.png`;
  }
}

const ALPHA_TRANSPARENT_THRESHOLD = 10;

// hair/eyes 원화 우하단 구석에 작은 반짝이 워터마크(Gemini Gem 서명 아이콘으로 추정)가 항상
// 찍혀 있다 — trim()은 이미지 전체 불투명 픽셀의 bounding box를 잡기 때문에, 본체(머리카락/눈)와
// 떨어진 이 작은 점 하나가 trim 결과 캔버스를 우하단으로 확장시켜 레이어 정렬을 어긋나게 만든다.
// 위치가 파일마다 조금씩 달라 고정 좌표로 자를 수 없어서, "연결된 성분"(connected component)
// 단위로 나눠 전체 픽셀의 1% 미만인 작은 성분(워터마크 등 잡음)만 투명화하는 방식으로 제거한다.
// 눈은 좌우가 서로 분리된 두 덩어리라 "가장 큰 것 하나만 남기기"는 쓸 수 없다 — 크기 임계값 방식이어야 함.
const MIN_COMPONENT_AREA_FRACTION = 0.01;

async function removeStrayBlobs(image: Sharp): Promise<Sharp> {
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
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
  if (removedPixels > 0) {
    const droppedComponents = areas.filter((a) => a < minArea).length;
    console.log(`  [stray-blob] 잡음 성분 ${droppedComponents}개(${removedPixels}px) 투명화`);
  }

  return sharp(data, { raw: { width, height, channels } });
}

// 실측해보니 이 소스의 "마젠타" 배경은 순정 (255,0,255)가 아니라 (200,25,150) 근처의
// 어두운 자홍색이었다 — 그래서 절대값 임계치 대신 "G가 R/B보다 확연히 낮고, R과 B는
// 서로 비슷한 수준"이라는 자홍색 특유의 색조 패턴으로 판별한다.
function isMagentaish(r: number, g: number, b: number): boolean {
  return g < 120 && r - g > 60 && b - g > 60 && Math.abs(r - b) < 100;
}

// "여성 베이직(앞뒤좌우).png"만 (107,107,107) 근처의 무채색 배경이었다 — R/G/B가 서로
// 비슷한 중간 밝기 회색을 배경으로 판별. 코너 샘플링만 쓰므로 캐릭터 자체에 회색 톤이
// 있어도(예: 흰머리) 오탐 위험은 낮다.
function isGrayish(r: number, g: number, b: number): boolean {
  const avg = (r + g + b) / 3;
  const maxDiff = Math.max(Math.abs(r - avg), Math.abs(g - avg), Math.abs(b - avg));
  return maxDiff < 15 && avg > 30 && avg < 180;
}

type BackgroundKind = "transparent" | "magenta" | "gray" | "unknown";

async function detectBackground(
  filePath: string
): Promise<{ kind: BackgroundKind; width: number; height: number; channels: number; data: Buffer }> {
  const { data, info } = await sharp(filePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  function pixelAt(x: number, y: number) {
    const idx = (y * width + x) * channels;
    return { r: data[idx], g: data[idx + 1], b: data[idx + 2], a: data[idx + 3] };
  }

  const samplePoints = [
    { x: 0, y: 0 },
    { x: width - 1, y: 0 },
    { x: 0, y: height - 1 },
    { x: width - 1, y: height - 1 },
    { x: Math.floor(width / 2), y: 0 },
    { x: 0, y: Math.floor(height / 2) },
  ];
  const samples = samplePoints.map(({ x, y }) => pixelAt(x, y));

  const transparentCount = samples.filter((p) => p.a < ALPHA_TRANSPARENT_THRESHOLD).length;
  if (transparentCount >= samples.length / 2) {
    return { kind: "transparent", width, height, channels, data };
  }

  const magentaCount = samples.filter((p) => isMagentaish(p.r, p.g, p.b)).length;
  if (magentaCount >= samples.length / 2) {
    return { kind: "magenta", width, height, channels, data };
  }

  const grayCount = samples.filter((p) => isGrayish(p.r, p.g, p.b)).length;
  if (grayCount >= samples.length / 2) {
    return { kind: "gray", width, height, channels, data };
  }

  return { kind: "unknown", width, height, channels, data };
}

// 웹 배포에 적합하도록: 투명 여백을 trim(살짝 여유 패딩)하고, 최대 변 길이를 제한하고,
// PNG를 최대 압축으로 저장한다. 원본은 대부분 여백이 90% 안팎이라 trim 효과가 크다.
// 실제 게임 내 최대 표시 크기는 BattleScene 아바타(150px)/캐릭터 생성 화면 미리보기(160px) 정도라
// 256이면 레티나 여유까지 충분(기존 1024는 방어구 슬라이싱 여지를 남겨두려 크게 잡았던 값이라 과함).
const MAX_DIMENSION = 256;
const TRIM_PADDING = 12;

// sharp resize/extend 순서 버그(CLAUDE.md 이미지 파이프라인 백로그 참고): trim().extend().resize()로
// 체이닝하면 sharp가 내부적으로 resize를 extend보다 먼저 적용해버려서, MAX_DIMENSION 의도와 달리
// 실제 출력이 MAX_DIMENSION + TRIM_PADDING*2까지 나왔다(예: 1024 지정 시 1048 출력).
// trim → resize → extend를 toBuffer()로 단계 분리해서 실행 순서를 강제한다.
async function finalizeAndSave(image: Sharp, outPath: string) {
  // 마젠타/회색 키잉 경로는 raw 픽셀 버퍼(sharp(buf, {raw:...}))에서 시작하는데, raw 버퍼는
  // 포맷 헤더가 없어서 toBuffer()로 뽑은 뒤 sharp()로 다시 감쌀 때 자동 인식이 안 된다.
  // 각 중간 단계를 명시적으로 PNG 인코딩해서 다음 단계가 항상 유효한 PNG를 받게 한다.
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

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const files = (await readdir(RAW_DIR)).filter((f) => /\.png$/i.test(f));
  const outfitFiles = (await readdir(OUTFIT_RAW_DIR).catch(() => [])).filter((f) => /\.png$/i.test(f));
  const hairFiles = (await readdir(HAIR_RAW_DIR).catch(() => [])).filter((f) => /\.png$/i.test(f));
  const eyeFiles = (await readdir(EYE_RAW_DIR).catch(() => [])).filter((f) => /\.png$/i.test(f));
  if (files.length === 0 && outfitFiles.length === 0 && hairFiles.length === 0 && eyeFiles.length === 0) {
    console.error(`[ingest] ${RAW_DIR}, ${OUTFIT_RAW_DIR}, ${HAIR_RAW_DIR}, ${EYE_RAW_DIR}에 png 파일이 없습니다.`);
    process.exit(1);
  }

  const parseFailures: ParseFailure[] = [];
  const parsed: ParsedAsset[] = [];

  for (const file of files) {
    const result = parseFileName(file, RAW_DIR);
    if (isParseFailure(result)) parseFailures.push(result);
    else parsed.push(result);
  }
  for (const file of outfitFiles) {
    const result = parseFileName(file, OUTFIT_RAW_DIR);
    if (isParseFailure(result)) parseFailures.push(result);
    else parsed.push(result);
  }
  for (const file of hairFiles) {
    const result = parseHairOrEyeFileName(file, HAIR_RAW_DIR, "hair", HAIR_STYLE_ORDER);
    if (isParseFailure(result)) parseFailures.push(result);
    else parsed.push(result);
  }
  for (const file of eyeFiles) {
    const result = parseHairOrEyeFileName(file, EYE_RAW_DIR, "eye", EYE_STYLE_ORDER);
    if (isParseFailure(result)) parseFailures.push(result);
    else parsed.push(result);
  }

  // 같은 정체성(gender+assetType+variant+direction+pose)에 원본(마젠타)과 "배경제거_" 버전이
  // 둘 다 있으면, 이미 사람이 정리한 배경제거 버전을 쓰고 원본은 건너뛴다.
  const byIdentity = new Map<string, ParsedAsset[]>();
  for (const a of parsed) {
    const key = identityKey(a);
    const list = byIdentity.get(key) ?? [];
    list.push(a);
    byIdentity.set(key, list);
  }

  const selected: ParsedAsset[] = [];
  const skippedDuplicates: { sourceFile: string; reason: string }[] = [];
  byIdentity.forEach((list: ParsedAsset[]) => {
    if (list.length === 1) {
      selected.push(list[0]);
      return;
    }
    const preCleanedVersion = list.find((a) => a.preCleaned);
    const chosen = preCleanedVersion ?? list[0];
    selected.push(chosen);
    list.forEach((a) => {
      if (a !== chosen) {
        skippedDuplicates.push({
          sourceFile: a.sourceFile,
          reason: `같은 자산의 중복 파일 — "${chosen.sourceFile}" 사용, 이 파일은 건너뜀`,
        });
      }
    });
  });

  const manifest: ManifestEntry[] = [];
  const backgroundFailures: ParseFailure[] = [];

  for (const asset of selected) {
    const srcPath = path.join(asset.sourceDir, asset.sourceFile);
    const outFile = standardFileName(asset);
    const outPath = path.join(OUT_DIR, outFile);

    const bg = await detectBackground(srcPath);

    if (bg.kind === "unknown") {
      backgroundFailures.push({
        sourceFile: asset.sourceFile,
        reason: "배경이 투명하지도 마젠타/회색에 가깝지도 않아 자동 판별 불가",
      });
      continue;
    }

    let backgroundLabel: ManifestEntry["background"];
    const needsStrayBlobRemoval = asset.assetType === "hair" || asset.assetType === "eye";

    if (bg.kind === "transparent") {
      const image = needsStrayBlobRemoval ? await removeStrayBlobs(sharp(srcPath)) : sharp(srcPath);
      await finalizeAndSave(image, outPath);
      backgroundLabel = "already-transparent";
    } else {
      const predicate = bg.kind === "magenta" ? isMagentaish : isGrayish;
      const buf = Buffer.from(bg.data);
      for (let i = 0; i < buf.length; i += bg.channels) {
        if (predicate(buf[i], buf[i + 1], buf[i + 2])) {
          buf[i + 3] = 0;
        }
      }
      // ensureAlpha()를 거쳤으므로 channels는 항상 4(RGBA)
      const keyed = sharp(buf, { raw: { width: bg.width, height: bg.height, channels: 4 } });
      const image = needsStrayBlobRemoval ? await removeStrayBlobs(keyed) : keyed;
      await finalizeAndSave(image, outPath);
      backgroundLabel = bg.kind === "magenta" ? "magenta-keyed" : "gray-keyed";
    }

    manifest.push({
      file: outFile,
      gender: asset.gender,
      assetType: asset.assetType,
      variant: asset.variant,
      direction: asset.direction,
      pose: asset.pose,
      sourceFile: asset.sourceFile,
      background: backgroundLabel,
    });
  }

  // 몬스터 인제스트 스크립트(ingest_monster_assets.py)가 같은 파일의 "monsters" 섹션을 쓰므로,
  // 그쪽을 덮어쓰지 않도록 기존 파일을 읽어 병합한다.
  let existing: Record<string, unknown> = {};
  try {
    existing = JSON.parse(await readFile(MANIFEST_PATH, "utf-8"));
  } catch {
    // 파일이 없으면 새로 만든다
  }
  delete existing.assets; // 이전 스키마(성별/캐릭터만 있던 시절)의 잔재 — "characters"로 대체

  await writeFile(
    MANIFEST_PATH,
    JSON.stringify(
      {
        ...existing,
        generatedAt: new Date().toISOString(),
        characters: manifest,
      },
      null,
      2
    ),
    "utf-8"
  );

  console.log(`[ingest] 완료: ${manifest.length}개 이미지 처리 → ${OUT_DIR}`);
  console.log(`[ingest] 매니페스트 작성: ${MANIFEST_PATH}`);

  const allFailures = [...parseFailures, ...backgroundFailures];
  if (skippedDuplicates.length > 0) {
    console.log(`\n[ingest] 중복 파일 (배경제거 버전 우선 사용, 처리 안 함) ${skippedDuplicates.length}건:`);
    skippedDuplicates.forEach((f) => console.log(`  - ${f.sourceFile}: ${f.reason}`));
  }
  if (allFailures.length > 0) {
    console.log(`\n[ingest] 처리 실패/애매한 파일 ${allFailures.length}건 — 파일명 또는 규칙 보완 필요:`);
    allFailures.forEach((f) => console.log(`  - ${f.sourceFile}: ${f.reason}`));
  } else {
    console.log(`[ingest] 파싱/배경 판별 실패 없음`);
  }
}

main().catch((err) => {
  console.error("[ingest] 실패:", err);
  process.exit(1);
});
