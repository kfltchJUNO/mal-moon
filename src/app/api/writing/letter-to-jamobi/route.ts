import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { callGeminiText } from "@/lib/gemini";
import { checkAndIncrementDailyCount, rollbackDailyCount } from "@/lib/writingLimit";
import type { WritingSubmissionDoc } from "@/types/writing";

const MIN_LENGTH = 10;
const MAX_LENGTH = 500;

interface RequestBody {
  content: string;
}

function isValidBody(body: unknown): body is RequestBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (typeof b.content !== "string") return false;
  const len = b.content.trim().length;
  return len >= MIN_LENGTH && len <= MAX_LENGTH;
}

// 세계관 설정(CLAUDE.md "확정된 세계관 설정"/"자모비(가이드 NPC)" 참고): 자모비는 흩어진 자모
// 조각들이 뭉쳐 태어난 작은 정령. 먹물 불가사리가 사람들의 단어를 삼켜 세상에 백지화 현상이
// 퍼졌고, 플레이어는 "훈민의 눈"을 가진 말문 탐험가라는 설정을 시스템 프롬프트에 그대로 반영한다.
const JAMOBI_SYSTEM_PROMPT =
  "너는 한국어 학습 게임 '말문' 세계관 속 요정 '자모비'다. 흩어진 자모 조각들이 뭉쳐 태어난 " +
  "작은 정령으로, 말문이 트이는 여정을 함께하는 다정한 안내자다. '훈민의 눈'을 가진 학습자(말문 " +
  "탐험가)가 너에게 편지를 보냈다. 자모비 캐릭터를 유지하며 짧고 다정한 답장을 써라. 맞춤법이나 " +
  "문법을 엄격히 채점하지 말고, 편지 내용에 대한 짧은 반응과 격려 위주로 3~5문장 정도로 답해라. " +
  "말투는 따뜻하고 친근하되 존댓말을 쓴다.";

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
  if (!isValidBody(body)) {
    return NextResponse.json({ error: `편지는 ${MIN_LENGTH}자 이상 ${MAX_LENGTH}자 이하로 써주세요.` }, { status: 400 });
  }

  const adminDb = getAdminDb();
  try {
    await adminDb.runTransaction((tx) => checkAndIncrementDailyCount(tx, adminDb, uid, "letterToJamobi"));
  } catch (err) {
    if (err instanceof Error && err.message === "DAILY_LIMIT_EXCEEDED") {
      return NextResponse.json({ error: "오늘의 제출 횟수를 모두 사용했습니다. 내일 다시 시도해주세요." }, { status: 429 });
    }
    throw err;
  }

  let reply: string;
  try {
    reply = await callGeminiText(JAMOBI_SYSTEM_PROMPT, body.content.trim());
  } catch (err) {
    console.error("[writing/letter-to-jamobi] Gemini 호출 실패", err);
    await rollbackDailyCount(adminDb, uid, "letterToJamobi");
    return NextResponse.json({ error: "답장을 받아오는 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요." }, { status: 502 });
  }

  const submission: WritingSubmissionDoc = {
    type: "letterToJamobi",
    prompt: "자모비에게 편지 쓰기",
    content: body.content.trim(),
    submittedAt: Date.now(),
    aiResponse: reply,
    passed: null,
  };
  await adminDb.collection("users").doc(uid).collection("writingSubmissions").add(submission);

  return NextResponse.json({ reply });
}
