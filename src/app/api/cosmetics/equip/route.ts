import type { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { handlePlayerRequest } from "@/lib/playerAuth";
import { equipCosmetic } from "@/lib/cosmeticServer";

// 23단계(꾸미기 아이템): 가진 물건 착용 또는 해제(cosmeticId: null).
export async function POST(req: NextRequest) {
  return handlePlayerRequest(req, async (uid, body) => ({
    equippedCosmetics: await equipCosmetic(getAdminDb(), uid, body.slot, body.cosmeticId),
  }));
}
