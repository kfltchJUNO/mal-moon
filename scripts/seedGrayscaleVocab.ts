// 대규모 확장 2단계: 왕초보(absoluteBeginner) 뜻 맞추기 어휘 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:grayscaleVocab
//
// seedQuestions.ts를 그대로 재사용하지 않는 이유: 그 스크립트는 문서 ID로 item.word(단어 그대로)를
// 쓰는데, 실제로 이 배치의 단어 다수(사과/우유/물/밥/빵/옷/신발/가방/모자/책/눈/친구/집/바지 등)가
// 기존 초급001.json이 이미 같은 word로 시딩해둔 표준 문서와 겹쳐서, 그대로 실행하면 기존 문서를
// 덮어써 버린다(실제로 한 번 사고가 나서 초급001.json 재시딩으로 복구한 뒤 이 스크립트로 교체함).
// vocabulary_items 문서 ID는 클라이언트가 전혀 참조하지 않으므로(컬렉션 전체 스캔 후 .data()만
// 사용, play/page.tsx 참고) `grayscale_{word}` 접두어로 네임스페이스를 분리해도 기능에 영향 없다
// — item.word 필드 자체는 원래 단어 그대로 유지해서 화면 표시/정답 판정은 그대로 동작한다.
import { config } from "dotenv";
import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";

const SEED_DIR = "data/seeds/grayscale-vocab";

interface RawGrayscaleVocabEntry {
  word: string;
  meaning: string;
  exampleSentence: string;
  difficulty: string;
  questionType: "fillBlank";
  choices: string[];
}

function loadSeedFile(fileName: string): RawGrayscaleVocabEntry[] {
  const absPath = path.resolve(process.cwd(), SEED_DIR, fileName);
  const raw = readFileSync(absPath, "utf-8");
  return JSON.parse(raw) as RawGrayscaleVocabEntry[];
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

    for (const entry of entries) {
      if (!entry.choices.includes(entry.word)) {
        throw new Error(`[seed] "${entry.word}"의 choices에 정답(word)이 없습니다.`);
      }
      const docId = `grayscale_${entry.word}`;
      const docRef = adminDb.collection("vocabulary_items").doc(docId);
      batch.set(
        docRef,
        {
          word: entry.word,
          meaning: entry.meaning,
          exampleSentence: entry.exampleSentence,
          difficulty: entry.difficulty,
          questionType: entry.questionType,
          choices: entry.choices,
          answer: entry.word,
          contentType: "vocab",
          seedId,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      total += 1;
    }

    console.log(`[seed] ${fileName}: ${entries.length}개 항목 로드`);
  }

  await batch.commit();
  console.log(`[seed] 완료: vocabulary_items 컬렉션에 grayscale 어휘 ${total}개 업로드(문서 ID grayscale_{word} 접두어)`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
