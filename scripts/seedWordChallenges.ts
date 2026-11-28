// 단어 조합 챌린지 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:wordChallenges
//
// requiredJamo는 저장하지 않는다 — targetWord에서 lib/hangul.ts + lib/jamo.ts로 매번 계산한다
// (types/jamo.ts 주석 참고). 티어도 하드코딩하지 않고, targetWord를 분해해서 필요한 자모 중
// 가장 높은 티어를 그 단어의 티어로 자동 산출한다(CLAUDE.md "목표 단어는 필요한 자모의 최고
// 티어를 기준으로 난이도 분류" 원칙). 수작업 눈검증 실수로 티어가 어긋나는 걸 막는 목적.
import { config } from "dotenv";
import path from "node:path";
import { readFileSync } from "node:fs";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { decomposeWord } from "../src/lib/hangul";
import { JAMO_TIER_LOOKUP } from "../src/lib/jamo";
import { TIER_ORDER } from "../src/types/jamo";
import type { JamoTier, WordChallengeDoc } from "../src/types/jamo";

// pronunciationAudioUrl은 이 스크립트가 절대 건드리지 않는다 — /admin/audio가 Admin SDK로 직접
// 쓰는 필드라, 여기서 그 필드를 포함해 merge:true로 쓰면 재시딩 때마다 관리자가 업로드해둔
// 발음 URL이 도로 지워진다(대규모 확장 3단계). 아예 타입에서 빼서 쓰기 객체에 안 실리게 한다.
type ChallengeInput = Omit<WordChallengeDoc, "tier" | "pronunciationAudioUrl">;

const DEFAULT_REWARD = { gold: 15, exp: 8 };

// 최초 8개(1단계). definition은 TOPIK 초급 수준 쉬운 설명(사전적 정의 그대로 쓰지 않음),
// exampleSentence는 세계관 연결 권장.
const BASE_CHALLENGES: Record<string, ChallengeInput> = {
  furniture: {
    targetWord: "가구",
    reward: { gold: 15, exp: 8 },
    definition: "방에 놓고 쓰는 물건, 책상이나 옷장 같은 것",
    exampleSentence: "할머니 방에는 오래된 가구가 많았습니다.",
  },
  tree: {
    targetWord: "나무",
    reward: { gold: 15, exp: 8 },
    definition: "땅에서 자라고 잎과 가지가 있는 커다란 식물",
    exampleSentence: "마을 어귀에 커다란 나무가 서 있었습니다.",
  },
  bridge: {
    targetWord: "다리",
    reward: { gold: 15, exp: 8 },
    definition: "강이나 길을 건너갈 수 있게 만든 것",
    exampleSentence: "다리를 건너면 오래된 숲으로 갈 수 있어요.",
  },
  head: {
    targetWord: "머리",
    reward: { gold: 15, exp: 8 },
    definition: "몸의 맨 위, 눈과 코와 입이 있는 부분",
    exampleSentence: "다온은 머리를 긁적이며 다음 단어를 떠올렸습니다.",
  },
  sound: {
    targetWord: "소리",
    reward: { gold: 15, exp: 8 },
    definition: "귀로 들을 수 있는 것",
    exampleSentence: "먹물 불가사리가 삼킨 단어들이 작은 소리를 내며 흩어졌습니다.",
  },
  cloud: {
    targetWord: "구름",
    reward: { gold: 15, exp: 8 },
    definition: "하늘에 떠 있는 하얗거나 회색인 것",
    exampleSentence: "구름 사이로 햇살이 비쳤습니다.",
  },
  village: {
    targetWord: "마을",
    reward: { gold: 15, exp: 8 },
    definition: "사람들이 모여 사는 작은 동네",
    exampleSentence: "첫마을 사람들은 서로 다정하게 인사를 나눴습니다.",
  },
  elder: {
    targetWord: "어른",
    reward: { gold: 15, exp: 8 },
    definition: "다 자란 사람, 나이가 많은 사람",
    exampleSentence: "어른들에게는 높임말로 인사해야 합니다.",
  },
};

// 2차 이후 추가분: data/seeds/word-challanges/*.json (Gemini Gem 산출물 그대로) —
// requiredJamo 필드는 신뢰하지 않고 무시한다(저장도 안 하고, 검증도 targetWord 재분해로 자체 수행).
const ADDITIONAL_BATCH_FILES = ["data/seeds/word-challanges/1차추가.json"];

// 대규모 확장 2단계: absoluteBeginner 트랙 전용 자모 조합 챌린지. 파일 자체에 tier:"grayscale"가
// 박혀 있고 사용자가 명시적으로 "tier: grayscale로 시딩"을 요청했으므로, 아래 목록은
// computeWordTier()의 자동 계산을 거치지 않고 무조건 grayscale로 강제한다 — 대상 단어 상당수가
// 현재 JAMO_TIER_TABLE.grayscale(자음 8종+모음 2종)보다 넓은 자모(ㅗㅜㅈㅊㅍ 등)를 쓰기 때문에
// 자동 계산에 맡기면 beginner/intermediate로 분류돼 사용자 의도와 어긋난다. 이 자모들을
// grayscale-field 몬스터가 실제로 드랍하지 않는 이상 일부 챌린지는 당장은 완성이 어려울 수
// 있음 — 자모 드랍 테이블 확장 여부는 별도 결정 필요(CLAUDE.md 참고).
const GRAYSCALE_BATCH_FILES = ["data/seeds/word-challanges/기초 단어.json"];

interface RawChallengeEntry {
  targetWord: string;
  definition: string;
  exampleSentence: string;
  requiredJamo?: string[] | { jamo: string; tier: string; count: number }[];
}

function loadAdditionalBatch(relativePath: string): RawChallengeEntry[] {
  const absPath = path.resolve(process.cwd(), relativePath);
  const raw = readFileSync(absPath, "utf-8");
  return JSON.parse(raw) as RawChallengeEntry[];
}

// 12.5단계: JAMO_TIER_LOOKUP이 자모 하나당 여러 티어를 가질 수 있게 됨(grayscale/beginner/
// intermediate가 자모 7종을 공유) — 여기(난이도 자동 분류)는 일부러 기존 동작을 그대로 유지한다.
// 자모별로 "가장 높은 티어"를 취하고 단어 전체에서 다시 최고값을 뽑는 방식은 예전 단일值
// 룩업(마지막 티어가 덮어쓰는 방식)과 정확히 같은 결과를 낸다 — grayscale 확장 때문에 기존에
// 이미 시딩된 1차추가.json 등 무관한 단어들의 티어가 재실행 시 의도치 않게 낮아지는 걸 방지하는
// 목적(요청이 "targeted 자모 추가"였지 "기존 챌린지 재분류"가 아니었음). 특정 자모가 실제로 여러
// 티어에서 파밍 가능한지는 여기가 아니라 complete-challenge/route.ts의 소모 로직에서 반영한다.
function computeWordTier(word: string): JamoTier {
  let highestIndex = 0;
  for (const jamo of decomposeWord(word)) {
    const tiers = JAMO_TIER_LOOKUP[jamo];
    if (!tiers || tiers.length === 0) {
      throw new Error(`[seed] "${word}"의 자모 "${jamo}"가 어떤 티어에도 속하지 않음(미분류)`);
    }
    const highestTierIndex = Math.max(...tiers.map((t) => TIER_ORDER.indexOf(t)));
    if (highestTierIndex > highestIndex) highestIndex = highestTierIndex;
  }
  return TIER_ORDER[highestIndex];
}

async function seed() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();

  // challengeId -> {input, targetWord} — targetWord 중복 검사를 위해 별도 Set으로 추적
  const docs: Record<string, ChallengeInput> = {};
  // 개별 강제 티어(grayscale 배치용) — 없으면 computeWordTier()로 자동 계산
  const forcedTier: Record<string, JamoTier> = {};
  const seenTargetWords = new Set<string>();
  for (const input of Object.values(BASE_CHALLENGES)) {
    seenTargetWords.add(input.targetWord);
  }
  Object.assign(docs, BASE_CHALLENGES);

  const skipped: string[] = [];
  let grayscaleAddedCount = 0;
  let addedCount = 0;

  // grayscale 배치를 먼저 처리해서, 다른 배치와 targetWord가 겹치면 grayscale이 우선한다
  // (자동 계산이 아니라 사용자가 명시적으로 요청한 강제 티어이므로).
  for (const filePath of GRAYSCALE_BATCH_FILES) {
    const entries = loadAdditionalBatch(filePath);
    for (const entry of entries) {
      if (seenTargetWords.has(entry.targetWord)) {
        skipped.push(entry.targetWord);
        continue;
      }
      seenTargetWords.add(entry.targetWord);
      docs[entry.targetWord] = {
        targetWord: entry.targetWord,
        reward: DEFAULT_REWARD,
        definition: entry.definition,
        exampleSentence: entry.exampleSentence,
      };
      forcedTier[entry.targetWord] = "grayscale";
      grayscaleAddedCount += 1;
    }
  }

  for (const filePath of ADDITIONAL_BATCH_FILES) {
    const entries = loadAdditionalBatch(filePath);
    for (const entry of entries) {
      if (seenTargetWords.has(entry.targetWord)) {
        skipped.push(entry.targetWord);
        continue;
      }
      seenTargetWords.add(entry.targetWord);
      docs[entry.targetWord] = {
        targetWord: entry.targetWord,
        reward: DEFAULT_REWARD,
        definition: entry.definition,
        exampleSentence: entry.exampleSentence,
      };
      addedCount += 1;
    }
  }

  for (const [challengeId, input] of Object.entries(docs)) {
    const tier = forcedTier[challengeId] ?? computeWordTier(input.targetWord);
    const doc: Omit<WordChallengeDoc, "pronunciationAudioUrl"> = { ...input, tier };
    batch.set(adminDb.collection("wordChallenges").doc(challengeId), doc, { merge: true });
  }

  await batch.commit();

  console.log(`[seed] 완료: wordChallenges 컬렉션에 총 ${Object.keys(docs).length}개 문서 업로드 (기존 ${Object.keys(BASE_CHALLENGES).length}개 + grayscale 신규 ${grayscaleAddedCount}개 + 기타 신규 ${addedCount}개)`);
  if (skipped.length > 0) {
    console.log(`[seed] 중복으로 건너뜀 (${skipped.length}개): ${skipped.join(", ")}`);
  }
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
