import type { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { handlePlayerRequest } from "@/lib/playerAuth";
import { claimDailyQuest } from "@/lib/dailyQuestServer";

// 23단계(일일 퀘스트): 목표를 채운 퀘스트의 골드 보상 받기(하루 한 번).
export async function POST(req: NextRequest) {
  return handlePlayerRequest(req, (uid, body) => claimDailyQuest(getAdminDb(), uid, body.questId));
}
