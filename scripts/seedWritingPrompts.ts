// writing 트랙 "오늘의 한 문장" 제시어 초기 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:writingPrompts
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import type { WritingPromptDoc } from "../src/types/writing";

// 왕초보 수준(1음절~2음절, 일상 생활 어휘) — CLAUDE.md 요청 예시(학교/친구/사과/아침)를 그대로 포함.
const KEYWORDS = ["학교", "친구", "사과", "아침", "가족", "우유", "책", "비"];

async function main() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();
  KEYWORDS.forEach((keyword, i) => {
    const doc: WritingPromptDoc = { type: "dailySentence", keyword, active: true };
    batch.set(adminDb.collection("writingPrompts").doc(`dailySentence_${i + 1}`), doc, { merge: true });
  });
  await batch.commit();
  console.log(`writingPrompts ${KEYWORDS.length}개 시딩 완료`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
