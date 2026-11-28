// 서버 전용(23단계 꾸미기 아이템): 구매/착용. 가격·종류는 cosmetics.ts 목록이 기준이고 클라이언트가
// 보낸 가격은 받지 않는다. 라우트(/api/cosmetics/*)는 인증만 하고 처리는 여기서.
import type { Firestore } from "firebase-admin/firestore";
import { resolveActiveTrackContext } from "./activeTrackProgress";
import { GameRequestError } from "./serverSpawn";
import { findCosmetic, type CosmeticSlot, type EquippedCosmetics } from "./cosmetics";

const SLOTS: CosmeticSlot[] = ["pet", "aura"];

// 산 직후 바로 착용까지 해준다(상점에서 고른 걸 바로 보고 싶어하므로).
export async function buyCosmetic(
  adminDb: Firestore,
  uid: string,
  cosmeticId: unknown
): Promise<{ gold: number; ownedCosmetics: string[]; equippedCosmetics: EquippedCosmetics }> {
  const item = typeof cosmeticId === "string" ? findCosmetic(cosmeticId) : undefined;
  if (!item) throw new GameRequestError("없는 물건입니다.", 400);
  return adminDb.runTransaction(async (tx) => {
    const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);
    if (progress.ownedCosmetics.includes(item.id)) throw new GameRequestError("이미 가진 물건입니다.", 409);
    if (progress.gold < item.price) throw new GameRequestError(`골드가 부족합니다 (${item.price} 필요).`, 400);

    const update = {
      gold: progress.gold - item.price,
      ownedCosmetics: [...progress.ownedCosmetics, item.id],
      equippedCosmetics: { ...progress.equippedCosmetics, [item.slot]: item.id },
    };
    tx.set(trackProgressRef, update, { merge: true });
    return update;
  });
}

// 가진 물건을 착용(cosmeticId) 또는 그 칸을 비우기(null).
export async function equipCosmetic(
  adminDb: Firestore,
  uid: string,
  slotInput: unknown,
  cosmeticIdInput: unknown
): Promise<EquippedCosmetics> {
  const slot = SLOTS.find((s) => s === slotInput);
  if (!slot) throw new GameRequestError("잘못된 요청입니다.", 400);
  const cosmeticId = cosmeticIdInput ?? null;
  if (cosmeticId !== null) {
    const item = typeof cosmeticId === "string" ? findCosmetic(cosmeticId) : undefined;
    if (!item || item.slot !== slot) throw new GameRequestError("잘못된 물건입니다.", 400);
  }
  return adminDb.runTransaction(async (tx) => {
    const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);
    if (cosmeticId !== null && !progress.ownedCosmetics.includes(cosmeticId as string)) {
      throw new GameRequestError("가지고 있지 않은 물건입니다.", 400);
    }
    const next = { ...progress.equippedCosmetics, [slot]: cosmeticId as string | null };
    tx.set(trackProgressRef, { equippedCosmetics: next }, { merge: true });
    return next;
  });
}
