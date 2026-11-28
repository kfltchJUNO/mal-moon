import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireAdmin, AdminAuthError } from "@/lib/adminAuth";
import { invalidateAnswerCache } from "@/lib/serverSpawn";
import { QUESTION_KINDS, normalizeDraft, toAdminQuestion, type QuestionKind } from "@/lib/questionAdmin";
import type { VocabItem } from "@/types/vocab";

// 22단계(서당 훈장님 문제 관리): 문제 추가(id 없음) 또는 수정(id 있음).
//
// 수정할 수 있는 건 문장/뜻/보기/정답뿐이다. word는 학생 복습 기록(trackProgress/*/vocabProgress/{word})의
// 키라 바꾸면 기존 기록과 연결이 끊기고, 종류(난이도/유형)는 어느 트랙 학생이 받는지를 정해서 바꾸면
// 진행 중인 복습이 다른 트랙으로 넘어가 버린다 — 둘 다 생성 이후 고정.
//
// 새 어휘 문제의 word는 정답 단어 그대로(기존 시딩 데이터와 같은 관례). 같은 트랙에 같은 단어가
// 이미 있으면 복습 기록이 섞이므로 막는다. 조사/인사말 문제는 정답(조사, 인사말)이 여러 문제에
// 반복되므로 word를 고유한 내부 id로 만든다(기존 particleFill_* 시딩과 같은 방식).
const DOC_ID_PATTERN = /^[^/]{1,200}$/;

interface SaveRequest {
  id?: unknown;
  kind?: unknown;
  exampleSentence?: unknown;
  meaning?: unknown;
  choices?: unknown;
  answer?: unknown;
}

class SaveError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  let adminEmail: string;
  try {
    adminEmail = (await requireAdmin(idToken)).email;
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const body = (await req.json().catch(() => null)) as SaveRequest | null;
  if (
    !body ||
    typeof body.exampleSentence !== "string" ||
    typeof body.meaning !== "string" ||
    typeof body.answer !== "string" ||
    !Array.isArray(body.choices) ||
    !body.choices.every((c) => typeof c === "string")
  ) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }
  const { draft, error } = normalizeDraft({
    exampleSentence: body.exampleSentence,
    meaning: body.meaning,
    choices: body.choices as string[],
    answer: body.answer,
  });
  if (error) {
    return NextResponse.json({ error }, { status: 400 });
  }

  const adminDb = getAdminDb();
  const collection = adminDb.collection("vocabulary_items");
  const audit = { updatedAt: new Date().toISOString(), updatedBy: adminEmail };

  try {
    let savedId: string;
    if (body.id !== undefined) {
      if (typeof body.id !== "string" || !DOC_ID_PATTERN.test(body.id)) {
        throw new SaveError("잘못된 문제 id입니다.", 400);
      }
      const ref = collection.doc(body.id);
      await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new SaveError("존재하지 않는 문제입니다.", 404);
        tx.update(ref, { ...draft, ...audit });
      });
      savedId = body.id;
    } else {
      const kindDef = QUESTION_KINDS.find((k) => k.kind === (body.kind as QuestionKind));
      if (!kindDef) throw new SaveError("문제 종류를 골라주세요.", 400);

      const isVocab = kindDef.contentType === "vocab";
      const word = isVocab ? draft.answer : `${kindDef.contentType}_custom_${Date.now().toString(36)}`;
      if (isVocab) {
        const sameWord = await collection.where("word", "==", word).where("difficulty", "==", kindDef.difficulty).limit(1).get();
        if (!sameWord.empty) {
          throw new SaveError(`이 트랙에 '${word}' 단어 문제가 이미 있습니다. 기존 문제를 수정해 주세요.`, 409);
        }
      }

      savedId = `${kindDef.kind}_${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
      const item: VocabItem = {
        word,
        ...draft,
        difficulty: kindDef.difficulty,
        questionType: "fillBlank",
        contentType: kindDef.contentType,
      };
      await collection.doc(savedId).create({ ...item, ...audit });
    }

    invalidateAnswerCache();
    const saved = await collection.doc(savedId).get();
    return NextResponse.json({ question: toAdminQuestion(saved.id, saved.data() as VocabItem) });
  } catch (err) {
    if (err instanceof SaveError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
}
