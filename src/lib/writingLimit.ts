import type { Firestore, Transaction } from "firebase-admin/firestore";
import { WRITING_DAILY_LIMIT, type WritingDailyCountDoc, type WritingSubmissionType } from "@/types/writing";

// KST(UTC+9) 기준 "YYYY-MM-DD" — 서버가 UTC로 도는 환경이라도 학생 체감 기준(자정)에 맞춘다.
export function todayKstDateString(): string {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

// 트랜잭션 안에서 유형별 일일 제출 횟수를 검증+증가한다. 한도 초과면 예외를 던진다(호출부가
// 이 에러 메시지로 400 응답을 만든다) — 서버가 최종 검증하는 원칙(CLAUDE.md)대로 클라이언트의
// 요청 횟수를 신뢰하지 않고 Firestore 카운터 문서 기준으로 판단한다.
export async function checkAndIncrementDailyCount(
  tx: Transaction,
  adminDb: Firestore,
  uid: string,
  type: WritingSubmissionType
): Promise<void> {
  const ref = adminDb.collection("users").doc(uid).collection("writingDailyCounts").doc(type);
  const snap = await tx.get(ref);
  const today = todayKstDateString();
  const existing = snap.exists ? (snap.data() as WritingDailyCountDoc) : null;
  const currentCount = existing && existing.date === today ? existing.count : 0;

  if (currentCount >= WRITING_DAILY_LIMIT) {
    throw new Error("DAILY_LIMIT_EXCEEDED");
  }

  tx.set(ref, { date: today, count: currentCount + 1 }, { merge: true });
}

// Gemini 호출(카운트 증가 이후, 별도 시점)이 실패했을 때 소모된 카운트를 되돌린다 — 그대로 두면
// 서버 쪽 일시 오류(모델 응답 실패 등)만으로 학생의 일일 횟수가 억울하게 줄어든다. 카운트 증가
// 자체를 Gemini 호출과 한 트랜잭션으로 묶지 않은 이유(재시도 시 중복 API 호출 방지)는 그대로
// 유지하면서, 실패가 확정된 뒤에만 별도 트랜잭션으로 보정한다.
export async function rollbackDailyCount(adminDb: Firestore, uid: string, type: WritingSubmissionType): Promise<void> {
  const ref = adminDb.collection("users").doc(uid).collection("writingDailyCounts").doc(type);
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const existing = snap.data() as WritingDailyCountDoc;
    const today = todayKstDateString();
    if (existing.date !== today || existing.count <= 0) return;
    tx.set(ref, { date: today, count: existing.count - 1 }, { merge: true });
  });
}
