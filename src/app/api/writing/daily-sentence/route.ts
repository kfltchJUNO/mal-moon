import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { callGeminiJson } from "@/lib/gemini";
import { checkAndIncrementDailyCount, rollbackDailyCount } from "@/lib/writingLimit";
import type { WritingPromptDoc, WritingSubmissionDoc } from "@/types/writing";

interface RequestBody {
  promptId: string;
  content: string;
}

function isValidBody(body: unknown): body is RequestBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.promptId === "string" && b.promptId.length > 0 && typeof b.content === "string" && b.content.trim().length > 0;
}

interface GeminiGradeResult {
  passed: boolean;
  feedback: string;
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const idToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!idToken) {
    return NextResponse.json({ error: "인증 토큰이 없습니다." }, { status: 401 });
  }

  let uid: string;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: "유효하지 않은 토큰입니다." }, { status: 401 });
  }

  const body: unknown = await req.json();
  if (!isValidBody(body) || body.content.trim().length > 200) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const adminDb = getAdminDb();
  const promptRef = adminDb.collection("writingPrompts").doc(body.promptId);
  const promptSnap = await promptRef.get();
  if (!promptSnap.exists) {
    return NextResponse.json({ error: "존재하지 않는 제시어입니다." }, { status: 404 });
  }
  const prompt = promptSnap.data() as WritingPromptDoc;

  // 일일 제출 횟수는 Gemini 호출 전에 먼저 원자적으로 검증+증가한다 — 트랜잭션 재시도로 인해
  // 외부 API(Gemini)가 중복 호출되는 것을 막기 위해 카운터 증가와 Gemini 호출을 분리한다.
  try {
    await adminDb.runTransaction((tx) => checkAndIncrementDailyCount(tx, adminDb, uid, "dailySentence"));
  } catch (err) {
    if (err instanceof Error && err.message === "DAILY_LIMIT_EXCEEDED") {
      return NextResponse.json({ error: "오늘의 제출 횟수를 모두 사용했습니다. 내일 다시 시도해주세요." }, { status: 429 });
    }
    throw err;
  }

  let result: GeminiGradeResult;
  try {
    result = await callGeminiJson<GeminiGradeResult>(
      "너는 한국어 학습 앱 '말문'의 채점 도우미다. 학습자가 제시어를 활용해 지은 짧은 한국어 문장을 " +
        "평가한다. 문장이 자연스러운 한국어이고 제시어를 문맥에 맞게 올바르게 활용했으면 통과(passed: true)다. " +
        "격려하는 톤으로, 잘한 점을 먼저 언급하고 1~2문장으로 짧게 피드백해라. 엄격한 문법 채점이 아니라 " +
        "학습 동기를 북돋는 것이 목적이며, 학습자는 왕초보 수준일 수 있다.",
      `제시어: "${prompt.keyword}"\n학습자가 지은 문장: "${body.content.trim()}"`,
      {
        type: "OBJECT",
        properties: { passed: { type: "BOOLEAN" }, feedback: { type: "STRING" } },
        required: ["passed", "feedback"],
      }
    );
  } catch (err) {
    console.error("[writing/daily-sentence] Gemini 호출 실패", err);
    await rollbackDailyCount(adminDb, uid, "dailySentence");
    return NextResponse.json({ error: "채점 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요." }, { status: 502 });
  }

  const submission: WritingSubmissionDoc = {
    type: "dailySentence",
    prompt: prompt.keyword,
    content: body.content.trim(),
    submittedAt: Date.now(),
    aiResponse: result.feedback,
    passed: result.passed,
  };
  await adminDb.collection("users").doc(uid).collection("writingSubmissions").add(submission);

  return NextResponse.json({ passed: result.passed, feedback: result.feedback });
}
