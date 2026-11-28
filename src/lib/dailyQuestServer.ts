// 서버 전용(23단계 일일 퀘스트): 진행도 집계/조회/보상 지급. 라우트(/api/quests/*)는 인증만 하고
// 실제 처리는 이 함수들이 한다 — 로그인 토큰 없이도 실제 Firestore 트랜잭션을 검증할 수 있게 분리.
import { FieldValue, type DocumentReference, type Firestore, type Transaction } from "firebase-admin/firestore";
import { todayKstDateString } from "./writingLimit";
import { resolveActiveTrackContext } from "./activeTrackProgress";
import { GameRequestError } from "./serverSpawn";
import { DAILY_QUESTS, buildDailyQuestStatus, type DailyQuestDoc, type DailyQuestId, type DailyQuestStatus } from "./dailyQuests";

export function dailyQuestRef(trackProgressRef: DocumentReference, date: string = todayKstDateString()): DocumentReference {
  return trackProgressRef.collection("dailyQuests").doc(date);
}

// 게임플레이 API들이 자기 트랜잭션 안에서 호출 — FieldValue.increment는 사전 읽기가 필요 없어서
// 각 API의 "읽기 먼저, 쓰기 나중" 순서를 건드리지 않는다.
export function addDailyQuestProgress(
  tx: Transaction,
  trackProgressRef: DocumentReference,
  counts: Partial<Record<DailyQuestId, number>>
) {
  const increments: Record<string, FieldValue> = {};
  for (const [id, amount] of Object.entries(counts)) {
    if (amount && amount > 0) increments[id] = FieldValue.increment(amount);
  }
  if (Object.keys(increments).length === 0) return;
  tx.set(dailyQuestRef(trackProgressRef), increments, { merge: true });
}

export async function getDailyQuestStatus(adminDb: Firestore, uid: string): Promise<DailyQuestStatus[]> {
  return adminDb.runTransaction(async (tx) => {
    const { trackProgressRef } = await resolveActiveTrackContext(tx, adminDb, uid);
    const snap = await tx.get(dailyQuestRef(trackProgressRef));
    return buildDailyQuestStatus(snap.data() as DailyQuestDoc | undefined);
  });
}

// 목표를 채운 퀘스트의 골드 보상 — claimed 표시와 지급을 한 트랜잭션에서 처리해 중복 지급 방지.
export async function claimDailyQuest(
  adminDb: Firestore,
  uid: string,
  questId: unknown
): Promise<{ gold: number; quests: DailyQuestStatus[] }> {
  const quest = DAILY_QUESTS.find((q) => q.id === questId);
  if (!quest) throw new GameRequestError("잘못된 퀘스트입니다.", 400);
  return adminDb.runTransaction(async (tx) => {
    const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);
    const questRef = dailyQuestRef(trackProgressRef);
    const doc = (await tx.get(questRef)).data() as DailyQuestDoc | undefined;
    if (doc?.claimed?.[quest.id]) throw new GameRequestError("이미 보상을 받았습니다.", 409);
    if ((doc?.[quest.id] ?? 0) < quest.target) throw new GameRequestError("아직 목표를 채우지 못했습니다.", 400);

    const gold = progress.gold + quest.rewardGold;
    tx.set(trackProgressRef, { gold }, { merge: true });
    tx.set(questRef, { claimed: { [quest.id]: true } }, { merge: true });
    return { gold, quests: buildDailyQuestStatus({ ...doc, claimed: { ...doc?.claimed, [quest.id]: true } }) };
  });
}
