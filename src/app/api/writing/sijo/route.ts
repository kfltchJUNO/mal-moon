import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { decomposeSyllable } from "@/lib/hangul";
import { checkAndIncrementDailyCount } from "@/lib/writingLimit";
import type { WritingSubmissionDoc } from "@/types/writing";

// 3·4·3·4 음절 형식(CLAUDE.md 시조 짓기 설계) — 내용 채점은 하지 않고 이 형식 충족 여부만 판정한다.
const SIJO_SYLLABLE_COUNTS = [3, 4, 3, 4];

interface RequestBody {
  lines: string[];
}

function isValidBody(body: unknown): body is RequestBody {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return Array.isArray(b.lines) && b.lines.length === 4 && b.lines.every((l) => typeof l === "string");
}

// 공백을 제외한 문자 수 = 음절 수(한글 완성형 음절은 UTF-16 코드유닛 하나라 string.length로 정확히 셀 수 있다),
// 그리고 모든 문자가 실제 한글 완성형 음절인지(decomposeSyllable이 null이 아닌지)까지 함께 검증한다.
function checkLine(line: string, requiredCount: number): boolean {
  const stripped = line.replace(/\s/g, "");
  if (stripped.length !== requiredCount) return false;
  return Array.from(stripped).every((ch) => decomposeSyllable(ch) !== null);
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
  if (!isValidBody(body)) {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const adminDb = getAdminDb();
  try {
    await adminDb.runTransaction((tx) => checkAndIncrementDailyCount(tx, adminDb, uid, "sijo"));
  } catch (err) {
    if (err instanceof Error && err.message === "DAILY_LIMIT_EXCEEDED") {
      return NextResponse.json({ error: "오늘의 제출 횟수를 모두 사용했습니다. 내일 다시 시도해주세요." }, { status: 429 });
    }
    throw err;
  }

  const lineResults = body.lines.map((line, i) => checkLine(line, SIJO_SYLLABLE_COUNTS[i]));
  const passed = lineResults.every((ok) => ok);

  const submission: WritingSubmissionDoc = {
    type: "sijo",
    prompt: "3·4·3·4 음절 형식",
    content: body.lines.join(" / "),
    submittedAt: Date.now(),
    aiResponse: null,
    passed,
  };
  await adminDb.collection("users").doc(uid).collection("writingSubmissions").add(submission);

  return NextResponse.json({ passed, lineResults });
}
