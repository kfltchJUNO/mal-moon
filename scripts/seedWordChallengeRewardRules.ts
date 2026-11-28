// wordChallengeRewardRules 시딩 스크립트 (Admin SDK) — 16단계(누적형 장비 보상).
// 기준 수치는 CLAUDE.md 결정사항 참고. 사용법: npm run seed:wordChallengeRewardRules
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { TIER_ORDER, type JamoTier } from "../src/types/jamo";
import type { WordChallengeRewardRuleDoc } from "../src/types/wordChallengeReward";

// 요청 원문의 "기준 제안"에서 grayscale/topTier는 등급이 고정으로 주어졌고(common/legendary),
// 나머지 세 티어는 범위("common~rare"/"rare~epic"/"epic")였다 — 스키마상 등급 필드가 단일값이라
// 다음 기준으로 하나씩 확정했다: beginner는 범위 상단(rare, grayscale과의 차별화),
// intermediate도 범위 상단(epic) — 카탈로그가 4개 등급뿐이라 intermediate/advanced가 같은
// 등급(epic)을 공유하게 되지만, advanced는 완성 개수(10)가 더 많아 같은 등급이라도 도달까지
// 필요한 노력으로 차등된다. 최종: common → rare → epic → epic → legendary(단조 증가 유지).
const RULES: Record<JamoTier, WordChallengeRewardRuleDoc> = {
  grayscale: { wordsRequired: 3, equipmentRarity: "common" },
  beginner: { wordsRequired: 5, equipmentRarity: "rare" },
  intermediate: { wordsRequired: 7, equipmentRarity: "epic" },
  advanced: { wordsRequired: 10, equipmentRarity: "epic" },
  topTier: { wordsRequired: 10, equipmentRarity: "legendary" },
};

async function seed() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();

  for (const tier of TIER_ORDER) {
    batch.set(adminDb.collection("wordChallengeRewardRules").doc(tier), RULES[tier], { merge: true });
  }

  await batch.commit();
  console.log(`[seed] 완료: wordChallengeRewardRules 컬렉션에 ${TIER_ORDER.length}개 문서 업로드`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
