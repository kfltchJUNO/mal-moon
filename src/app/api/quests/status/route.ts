import type { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { handlePlayerRequest } from "@/lib/playerAuth";
import { getDailyQuestStatus } from "@/lib/dailyQuestServer";

// 23단계(일일 퀘스트): 활성 트랙의 오늘(KST) 퀘스트 진행도.
export async function POST(req: NextRequest) {
  return handlePlayerRequest(req, async (uid) => ({ quests: await getDailyQuestStatus(getAdminDb(), uid) }));
}
