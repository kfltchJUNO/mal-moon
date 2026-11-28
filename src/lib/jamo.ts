// 자모 티어 테이블 + 드랍/정제 확률 로직 (순수 함수, 클라이언트/서버 양쪽에서 import 가능).
// combat.ts와 같은 위치의 역할 — 실제 확률 계산은 항상 서버(API route)에서 이 함수들을 호출해서 하고,
// 클라이언트는 결과만 받는다(가챠 확률 클라이언트 노출 금지 원칙).
import { decomposeWord } from "./hangul";
import type { JamoTier } from "@/types/jamo";
import { TIER_ORDER } from "@/types/jamo";

interface WeightedJamo {
  jamo: string;
  weight: number;
}

// beginner만 실사용 빈도 기준 차등 가중치(4단계 실제 동작 범위). 나머지 티어는 CLAUDE.md에
// 나열된 자모를 균등 가중치로 채워둔 스키마 준비용 — 실사용 시점에 튜닝하면 된다.
const JAMO_TIER_TABLE: Record<JamoTier, WeightedJamo[]> = {
  // 대규모 확장 2단계: beginner(자음9+모음6)보다 확실히 축소된 최소 구성 — 자음 8종+모음 2종.
  // beginner와 동일한 상대적 가중치 구조(ㅇ>ㄱ>ㄴ>... , ㅏ>ㅣ)를 그대로 축소 적용.
  // 12.5단계에서 자모 챌린지 완주 가능성 문제로 자음 3종(ㅈㅊㅍ)+모음 4종(ㅗㅓㅜㅡ) targeted 추가
  // (전체 개방 아님) — 기존 10개와 동일한 스타일로 가중치 부여, beginner에도 있는 자모지만
  // JAMO_TIER_LOOKUP이 배열로 여러 티어를 허용하도록 함께 수정해서 두 티어 모두에서 정상 드랍/소모된다.
  grayscale: [
    { jamo: "ㅇ", weight: 12 },
    { jamo: "ㄱ", weight: 10 },
    { jamo: "ㄴ", weight: 9 },
    { jamo: "ㄹ", weight: 8 },
    { jamo: "ㅅ", weight: 7 },
    { jamo: "ㄷ", weight: 6 },
    { jamo: "ㅂ", weight: 5 },
    { jamo: "ㅁ", weight: 4 },
    { jamo: "ㅈ", weight: 4 },
    { jamo: "ㅊ", weight: 3 },
    { jamo: "ㅍ", weight: 3 },
    { jamo: "ㅏ", weight: 20 },
    { jamo: "ㅣ", weight: 16 },
    { jamo: "ㅗ", weight: 11 },
    { jamo: "ㅓ", weight: 10 },
    { jamo: "ㅜ", weight: 8 },
    { jamo: "ㅡ", weight: 7 },
    // "우유"(ㅇㅜㅇㅠ) 챌린지 완주에 필요 — ㅠ는 ㅜ와 다른 별도 모음이라 원래 요청한 7종에는
    // 없었지만 빠뜨리면 "우유"만 여전히 완주 불가능해서 같은 기준(intermediate 원본 weight=1
    // 대비 targeted 추가치)으로 함께 넣음.
    { jamo: "ㅠ", weight: 3 },
  ],
  beginner: [
    { jamo: "ㅇ", weight: 15 },
    { jamo: "ㄱ", weight: 13 },
    { jamo: "ㄴ", weight: 12 },
    { jamo: "ㄹ", weight: 11 },
    { jamo: "ㅅ", weight: 10 },
    { jamo: "ㄷ", weight: 9 },
    { jamo: "ㅂ", weight: 8 },
    { jamo: "ㅁ", weight: 7 },
    { jamo: "ㅎ", weight: 7 },
    { jamo: "ㅏ", weight: 20 },
    { jamo: "ㅣ", weight: 18 },
    { jamo: "ㅗ", weight: 15 },
    { jamo: "ㅓ", weight: 14 },
    { jamo: "ㅜ", weight: 12 },
    { jamo: "ㅡ", weight: 11 },
  ],
  intermediate: ["ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅐ", "ㅔ", "ㅑ", "ㅕ", "ㅛ", "ㅠ"].map((jamo) => ({
    jamo,
    weight: 1,
  })),
  advanced: ["ㄲ", "ㄸ", "ㅃ", "ㅆ", "ㅉ", "ㅘ", "ㅙ", "ㅚ", "ㅝ", "ㅞ", "ㅟ", "ㅢ"].map((jamo) => ({
    jamo,
    weight: 1,
  })),
  topTier: ["ㄳ", "ㄵ", "ㄶ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅄ"].map((jamo) => ({
    jamo,
    weight: 1,
  })),
};

// 자모 문자 → 그 자모가 등장하는 모든 티어 목록(TIER_ORDER 순서로 정렬, 즉 낮은 티어가 먼저).
// 4개 원본 티어(beginner~topTier)는 서로소 집합이라 항상 배열 길이 1이었지만, 12.5단계에서
// grayscale이 beginner와 자모 7종을 공유하게 되면서 한 자모가 여러 티어에 동시에 속할 수 있게
// 됐다 — 단일 티어로 접어버리면(overwrite) 한쪽 트랙의 먹물방울/챌린지 완료가 깨지므로 배열로
// 전부 보존한다(complete-challenge/route.ts가 후보 티어 전체를 합산해서 검증·소모).
export const JAMO_TIER_LOOKUP: Record<string, JamoTier[]> = {};
for (const tier of TIER_ORDER) {
  for (const { jamo } of JAMO_TIER_TABLE[tier]) {
    (JAMO_TIER_LOOKUP[jamo] ??= []).push(tier);
  }
}

export function pickWeightedJamo(tier: JamoTier, rng: () => number = Math.random): string {
  const table = JAMO_TIER_TABLE[tier];
  const totalWeight = table.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = rng() * totalWeight;
  for (const entry of table) {
    roll -= entry.weight;
    if (roll < 0) return entry.jamo;
  }
  return table[table.length - 1].jamo; // 부동소수 오차 대비 폴백
}

const BASE_DROP_CHANCE = 0.7;
const CRIT_DROP_BONUS = 0.05;
const MAX_DROP_CHANCE = 0.95;

export interface JamoDropResult {
  jamo: string;
  tier: JamoTier;
}

// 몬스터 처치 시 1회 굴림, 성공 시 자모 1개. 크리티컬 횟수만큼 드랍 확률 보너스가 붙는다.
export function rollJamoDrop(
  tier: JamoTier,
  critCount: number,
  rng: () => number = Math.random
): JamoDropResult | null {
  const chance = Math.min(MAX_DROP_CHANCE, BASE_DROP_CHANCE + critCount * CRIT_DROP_BONUS);
  if (rng() >= chance) return null;
  return { jamo: pickWeightedJamo(tier, rng), tier };
}

const NEXT_TIER_CHANCE = 0.05;

// 먹물방울 정제: 95% 같은 티어 랜덤 자모, 5% 한 단계 위 티어 랜덤 자모.
// topTier는 승급 대상이 없으므로 100% 같은 티어.
export function refineDroplet(tier: JamoTier, rng: () => number = Math.random): JamoDropResult {
  const tierIndex = TIER_ORDER.indexOf(tier);
  const nextTier = TIER_ORDER[tierIndex + 1];
  const resultTier = nextTier && rng() < NEXT_TIER_CHANCE ? nextTier : tier;
  return { jamo: pickWeightedJamo(resultTier, rng), tier: resultTier };
}

// 목표 단어를 분해해서 필요한 자모별 개수를 집계 — 단어 조합 챌린지 검증/미리보기 공용.
export function requiredJamoCounts(word: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const jamo of decomposeWord(word)) {
    counts.set(jamo, (counts.get(jamo) ?? 0) + 1);
  }
  return counts;
}

// 16단계(자모 티어 상속 규칙): 챌린지가 티어 T의 자모를 요구하면, T와 같거나 T보다 높은 티어의
// 같은 자모 재고로 충족할 수 있다(T보다 낮은 티어는 불가) — "상위 트랙에서 파밍한 자모가 하위
// 트랙 단어에도 쓰인다"는 방향만 허용하고 반대는 막는다. TIER_ORDER가 이미 낮은→높은 순서라
// T의 인덱스부터 끝까지 그대로 슬라이스하면 [T, T+1, ..., topTier] 오름차순이 되고, 이 순서
// 그대로 소모하면 "정확히 T부터 소모, 모자라면 한 단계씩 위 티어를 확인"도 자동으로 만족된다
// (상위 희귀 자모를 불필요하게 먼저 쓰지 않음).
//
// 기존에는 JAMO_TIER_LOOKUP(그 자모가 실제로 드랍되는 모든 티어)을 후보로 삼았는데, 이건 티어
// 계층과 무관하게 "드랍 테이블에 우연히 같이 등장하는지"만 봤다 — 예를 들어 grayscale과 beginner가
// 자모 7종을 공유해서 생긴 부수 효과였을 뿐, 의도된 상속 방향이 아니었다. 게다가 후보 정렬에 쓰던
// `.sort((a) => (a === challenge.tier ? -1 : 0))`는 비교 함수가 두 번째 인자를 무시하는 버그라
// 실제로는 challenge.tier가 앞으로 오지 않고 TIER_ORDER 원래 순서(낮은 티어 먼저)가 그대로
// 유지됐다 — 즉 하위 티어 자모가 먼저 소모되고, 하위 티어 자모로 상위 티어 챌린지를 완성하는 것도
// 가능했다(요청과 정반대 방향). 이 함수로 교체하면서 완전히 새로운 규칙으로 정리했다.
export function inheritedTierCandidates(requiredTier: JamoTier): JamoTier[] {
  const idx = TIER_ORDER.indexOf(requiredTier);
  return TIER_ORDER.slice(idx);
}
