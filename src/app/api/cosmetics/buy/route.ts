import type { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { handlePlayerRequest } from "@/lib/playerAuth";
import { buyCosmetic } from "@/lib/cosmeticServer";

// 23단계(꾸미기 아이템): 방물장수에게 골드로 사기(산 즉시 착용).
export async function POST(req: NextRequest) {
  return handlePlayerRequest(req, (uid, body) => buyCosmetic(getAdminDb(), uid, body.cosmeticId));
}
