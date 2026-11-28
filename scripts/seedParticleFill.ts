// 대규모 확장 2단계: 조사 넣기(particleFill) 문제 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:particleFill
//
// data/seeds/particle-fill/*.json은 seedQuestions.ts의 SeedItem과 필드가 다른 별도 포맷
// (sentence/correctAnswer/choices/explanation)이라 전용 스크립트로 분리 — VocabItem 스키마로
// 변환해서 기존 seedQuestions.ts와 동일한 vocabulary_items 컬렉션에 병합(merge)한다.
import { config } from "dotenv";
import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";

const SEED_DIR = "data/seeds/particle-fill";

interface RawParticleFillEntry {
  contentType: "particleFill";
  sentence: string;
  correctAnswer: string;
  choices: string[];
  explanation: string;
}

function loadSeedFile(fileName: string): RawParticleFillEntry[] {
  const absPath = path.resolve(process.cwd(), SEED_DIR, fileName);
  const raw = readFileSync(absPath, "utf-8");
  return JSON.parse(raw) as RawParticleFillEntry[];
}

async function seed() {
  const adminDb = getAdminDb();
  const dirPath = path.resolve(process.cwd(), SEED_DIR);
  const files = readdirSync(dirPath).filter((f) => f.endsWith(".json"));

  const batch = adminDb.batch();
  let total = 0;

  for (const fileName of files) {
    const entries = loadSeedFile(fileName);
    const seedId = path.basename(fileName, ".json");

    entries.forEach((entry, index) => {
      if (!entry.choices.includes(entry.correctAnswer)) {
        throw new Error(`[seed] "${entry.sentence}"의 choices에 정답(${entry.correctAnswer})이 없습니다.`);
      }
      const docId = `particleFill_${seedId}_${String(index + 1).padStart(2, "0")}`;
      const docRef = adminDb.collection("vocabulary_items").doc(docId);
      batch.set(
        docRef,
        {
          word: docId,
          meaning: entry.explanation,
          exampleSentence: entry.sentence,
          difficulty: "grayscale",
          questionType: "fillBlank",
          choices: entry.choices,
          answer: entry.correctAnswer,
          contentType: entry.contentType,
          seedId,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      total += 1;
    });

    console.log(`[seed] ${fileName}: ${entries.length}개 항목 로드`);
  }

  await batch.commit();
  console.log(`[seed] 완료: vocabulary_items 컬렉션에 particleFill 문항 ${total}개 업로드`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
