// 문제 데이터 시딩 스크립트 (Admin SDK, 서버사이드 전용 실행)
// 사용법: package.json의 "seed" 스크립트 참고
import { config } from "dotenv";
import { readFile } from "node:fs/promises";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";

type QuestionType = "fillBlank";

interface SeedItem {
  word: string;
  meaning: string;
  exampleSentence: string;
  difficulty: string;
  questionType: QuestionType;
  choices: string[];
}

const COLLECTION = "vocabulary_items";

async function loadSeedFile(fileName: string): Promise<SeedItem[]> {
  const filePath = path.resolve(process.cwd(), "data/seeds", fileName);
  const raw = await readFile(filePath, "utf-8");
  return JSON.parse(raw) as SeedItem[];
}

async function seed(fileName: string) {
  const items = await loadSeedFile(fileName);
  const seedId = path.basename(fileName, ".json");

  console.log(`[seed] ${fileName}: ${items.length}개 항목 로드`);

  const adminDb = getAdminDb();
  const batch = adminDb.batch();
  for (const item of items) {
    if (!item.choices.includes(item.word)) {
      throw new Error(`[seed] "${item.word}"의 choices에 정답(word)이 없습니다.`);
    }

    const docRef = adminDb.collection(COLLECTION).doc(item.word);
    batch.set(
      docRef,
      {
        word: item.word,
        meaning: item.meaning,
        exampleSentence: item.exampleSentence,
        difficulty: item.difficulty,
        questionType: item.questionType,
        choices: item.choices,
        answer: item.word,
        seedId,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  }

  await batch.commit();
  console.log(`[seed] 완료: ${COLLECTION} 컬렉션에 ${items.length}개 문서 업로드`);
}

const fileArg = process.argv[2];
if (!fileArg) {
  console.error("사용법: npm run seed -- <파일명.json> (data/seeds/ 기준 상대경로)");
  process.exit(1);
}

seed(fileArg).catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
