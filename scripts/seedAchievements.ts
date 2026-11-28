// 도전 과제(업적) 카탈로그 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:achievements
//
// 트랙별 콘텐츠 볼륨이 서로 다르다는 걸 감안해 threshold를 골랐다 — 특히 wordsCompleted는
// absoluteBeginner 트랙의 grayscale 단어 조합 챌린지가 총 9개뿐이라(12.6단계 기록) 50개처럼 큰
// 값은 그 트랙에서 영원히 달성 불가능해진다. 낮은/중간 두 단계(5, 20)로 잡아 standard 트랙에는
// 여전히 의미 있는 목표이면서 absoluteBeginner에서도 최소 하나는 현실적으로 노려볼 수 있게 했다
// (20은 absoluteBeginner 기준 여전히 어려울 수 있음 — 콘텐츠가 늘어나면 재조정 대상, CLAUDE.md 참고).
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import type { AchievementDoc } from "../src/types/achievement";

const CATALOG: Record<string, AchievementDoc> = {
  first_win: {
    title: "첫 승리",
    description: "몬스터와의 첫 전투에서 승리했습니다.",
    iconKey: "sword",
    condition: { type: "firstWin", threshold: 1 },
  },
  level_3: {
    title: "첫 걸음",
    description: "레벨 3을 달성했습니다.",
    iconKey: "sprout",
    condition: { type: "levelReached", threshold: 3 },
  },
  level_5: {
    title: "무럭무럭 자라는 중",
    description: "레벨 5를 달성했습니다.",
    iconKey: "sprout",
    condition: { type: "levelReached", threshold: 5 },
  },
  level_10: {
    title: "어엿한 탐험가",
    description: "레벨 10을 달성했습니다.",
    iconKey: "star",
    condition: { type: "levelReached", threshold: 10 },
  },
  level_15: {
    title: "달빛나루의 여행자",
    description: "레벨 15를 달성했습니다.",
    iconKey: "moon",
    condition: { type: "levelReached", threshold: 15 },
  },
  words_5: {
    title: "단어 수집가",
    description: "단어 조합 챌린지를 5개 완성했습니다.",
    iconKey: "book",
    condition: { type: "wordsCompleted", threshold: 5 },
  },
  words_20: {
    title: "단어 박사",
    description: "단어 조합 챌린지를 20개 완성했습니다.",
    iconKey: "books",
    condition: { type: "wordsCompleted", threshold: 20 },
  },
  monsters_20: {
    title: "몬스터 사냥꾼",
    description: "몬스터를 20마리 처치했습니다.",
    iconKey: "sword",
    condition: { type: "monstersDefeated", threshold: 20 },
  },
  monsters_50: {
    title: "몬스터 정복자",
    description: "몬스터를 50마리 처치했습니다.",
    iconKey: "crown",
    condition: { type: "monstersDefeated", threshold: 50 },
  },
};

async function seed() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();

  for (const [achievementId, doc] of Object.entries(CATALOG)) {
    batch.set(adminDb.collection("achievements").doc(achievementId), doc, { merge: true });
  }

  await batch.commit();
  console.log(`[seed] 완료: achievements 컬렉션에 ${Object.keys(CATALOG).length}개 문서 업로드`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
