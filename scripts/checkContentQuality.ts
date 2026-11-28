// 문제 콘텐츠 답안 중복/모호성 검사 스크립트 (Admin SDK, 읽기 전용 — 자동 수정 없음)
// 사용법: npm run check-content-quality
//
// 1. 리터럴 중복 검사: vocabulary_items(vocab/particleFill/greetingChoice 전부 이 컬렉션 하나에
//    저장되고 choices 필드를 공유한다 — types/vocab.ts 참고)의 choices 배열 안에 동일한
//    문자열이 2개 이상 있는 항목을 찾는다. wordChallenges(자모 조합형, WordChallengeDoc)는
//    애초에 choices 필드가 없는 스키마라(types/jamo.ts 참고 — 목표 단어를 자모로 조립하는
//    방식이라 "선택지" 개념 자체가 없음) 이번 검사 대상에서 제외하고, 그 사실을 리포트에 남긴다.
// 2. 의미적 모호성 검사(Gemini): 각 문제(예문+정답+전체 선택지)를 Gemini에 보내 "정답 외에
//    문맥상 자연스럽게 들어갈 수 있는 다른 선택지가 있는가"를 판단시킨다. 자동 수정은 하지
//    않고 report.json에 검토용 목록만 남긴다 — 실제 콘텐츠 수정은 사람이 결과를 보고 결정.
import { config } from "dotenv";
import path from "node:path";
import { writeFile } from "node:fs/promises";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import { callGeminiJson } from "../src/lib/gemini";
import type { VocabItem } from "../src/types/vocab";

const REPORT_PATH = path.resolve(process.cwd(), "report.json");
// Gemini 요청 사이 최소 간격 — 레이트리밋 방지용(문제 수가 적어 속도보다 안정성 우선).
const GEMINI_DELAY_MS = 300;

interface LiteralDuplicateFinding {
  docId: string;
  word: string;
  contentType: string;
  choices: string[];
  duplicatedValues: string[];
}

interface AmbiguityFinding {
  docId: string;
  word: string;
  contentType: string;
  exampleSentence: string;
  answer: string;
  choices: string[];
  otherViableChoices: string;
  reasoning: string;
}

interface AmbiguityResponse {
  ambiguous: boolean;
  otherViableChoices: string;
  reasoning: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findLiteralDuplicates(docId: string, item: VocabItem): LiteralDuplicateFinding | null {
  const counts = new Map<string, number>();
  for (const choice of item.choices) {
    counts.set(choice, (counts.get(choice) ?? 0) + 1);
  }
  const duplicatedValues = Array.from(counts.entries())
    .filter(([, count]) => count >= 2)
    .map(([value]) => value);
  if (duplicatedValues.length === 0) return null;
  return {
    docId,
    word: item.word,
    contentType: item.contentType ?? "vocab",
    choices: item.choices,
    duplicatedValues,
  };
}

const AMBIGUITY_SYSTEM_PROMPT = `당신은 한국어 초급 학습자를 위한 어휘 게임의 문제 검수자입니다.
빈칸(___)이 있는 예문과 정답, 그리고 전체 선택지 목록이 주어집니다.
정답 외의 다른 선택지 중에서, 그 빈칸에 넣어도 문법적으로 어색하지 않고 의미상으로도
자연스럽게 통하는 것이 있는지 판단하세요. 정답만큼 완벽하지 않아도 학습자 입장에서
"이것도 답이 될 수 있겠다"고 헷갈릴 만하면 모호하다고 판단합니다. 조사를 고르는 문제라면
문법적 자연스러움을, 단어를 고르는 문제라면 의미적 자연스러움을 기준으로 삼으세요.`;

const AMBIGUITY_SCHEMA = {
  type: "OBJECT" as const,
  properties: {
    ambiguous: { type: "BOOLEAN" as const },
    otherViableChoices: { type: "STRING" as const },
    reasoning: { type: "STRING" as const },
  },
  required: ["ambiguous", "otherViableChoices", "reasoning"],
};

// 429(rate limit)/503(일시적 과부하)는 재시도하면 성공할 가능성이 있어 지수 백오프로 최대
// 2회 재시도한다 — 다만 429가 "일일/분당 쿼터 자체를 소진"한 경우(무료 티어에서 흔함)라면
// 재시도로도 해결되지 않고 계속 같은 오류를 반환하니, 그 경우 결국 geminiErrors에 기록된다.
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 3000;

async function checkAmbiguity(item: VocabItem): Promise<AmbiguityResponse> {
  const userText = `예문: ${item.exampleSentence}\n정답: ${item.answer}\n전체 선택지: ${item.choices.join(", ")}`;
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await callGeminiJson<AmbiguityResponse>(AMBIGUITY_SYSTEM_PROMPT, userText, AMBIGUITY_SCHEMA);
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      const isRetryable = message.includes("(429)") || message.includes("(503)");
      if (!isRetryable || attempt === MAX_RETRIES) break;
      await sleep(RETRY_BASE_DELAY_MS * (attempt + 1));
    }
  }
  throw lastError;
}

async function main() {
  const adminDb = getAdminDb();

  console.log("[check] vocabulary_items 로드 중...");
  const vocabSnapshot = await adminDb.collection("vocabulary_items").get();
  const items = vocabSnapshot.docs.map((doc) => ({ docId: doc.id, item: doc.data() as VocabItem }));
  console.log(`[check] vocabulary_items 총 ${items.length}개 문서 로드 완료`);

  const wordChallengesSnapshot = await adminDb.collection("wordChallenges").get();
  console.log(
    `[check] wordChallenges 총 ${wordChallengesSnapshot.size}개 문서 확인 — choices 필드가 없는 스키마(자모 조합형)라 이번 검사 대상에서 제외합니다.`
  );

  // 1. 리터럴 중복 검사
  const literalFindings: LiteralDuplicateFinding[] = [];
  for (const { docId, item } of items) {
    const finding = findLiteralDuplicates(docId, item);
    if (finding) literalFindings.push(finding);
  }

  console.log(`\n=== 1. 리터럴 중복 검사 결과: ${literalFindings.length}건 ===`);
  for (const f of literalFindings) {
    console.log(
      `- [${f.contentType}] ${f.docId} (${f.word}): choices=${JSON.stringify(f.choices)} → 중복값: ${f.duplicatedValues.join(", ")}`
    );
  }
  if (literalFindings.length === 0) console.log("(중복 없음)");

  // 2. 의미적 모호성 검사 (Gemini)
  console.log(`\n=== 2. 의미적 모호성 검사 시작 (Gemini, 총 ${items.length}건) ===`);
  const ambiguityFindings: AmbiguityFinding[] = [];
  const errors: { docId: string; word: string; error: string }[] = [];
  let processed = 0;

  for (const { docId, item } of items) {
    processed += 1;
    try {
      const result = await checkAmbiguity(item);
      if (result.ambiguous) {
        ambiguityFindings.push({
          docId,
          word: item.word,
          contentType: item.contentType ?? "vocab",
          exampleSentence: item.exampleSentence,
          answer: item.answer,
          choices: item.choices,
          otherViableChoices: result.otherViableChoices,
          reasoning: result.reasoning,
        });
      }
    } catch (err) {
      errors.push({ docId, word: item.word, error: err instanceof Error ? err.message : String(err) });
    }
    if (processed % 10 === 0 || processed === items.length) {
      console.log(`[check] Gemini 검사 진행: ${processed}/${items.length}`);
    }
    await sleep(GEMINI_DELAY_MS);
  }

  console.log(`\n=== 2. 의미적 모호성 검사 결과: 모호 ${ambiguityFindings.length}건 / 오류 ${errors.length}건 ===`);
  for (const f of ambiguityFindings) {
    console.log(
      `- [${f.contentType}] ${f.docId} (${f.word}): "${f.exampleSentence}" → 정답 "${f.answer}" 외 모호: ${f.otherViableChoices} (${f.reasoning})`
    );
  }
  if (errors.length > 0) {
    console.log("\n[Gemini 호출 오류 목록]");
    for (const e of errors) console.log(`- ${e.docId} (${e.word}): ${e.error}`);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalVocabularyItems: items.length,
      wordChallengesExcludedCount: wordChallengesSnapshot.size,
      literalDuplicateCount: literalFindings.length,
      ambiguousCount: ambiguityFindings.length,
      geminiErrorCount: errors.length,
    },
    literalDuplicates: literalFindings,
    ambiguous: ambiguityFindings,
    geminiErrors: errors,
  };

  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2), "utf-8");
  console.log(`\n[check] report.json 저장 완료: ${REPORT_PATH}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
