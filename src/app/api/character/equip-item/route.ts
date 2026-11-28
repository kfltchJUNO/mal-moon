import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { computeCombatPower } from "@/lib/combatPower";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { EQUIPMENT_SLOTS, type EquipmentDoc, type EquipmentSlot } from "@/types/equipment";
import type { EquippedItems } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";

interface EquipItemRequest {
  slot: EquipmentSlot;
  itemId: string | null; // null = 해제
}

function isValidBody(body: unknown): body is EquipItemRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (!(EQUIPMENT_SLOTS as string[]).includes(b.slot as string)) return false;
  return b.itemId === null || typeof b.itemId === "string";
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
  const { slot, itemId } = body;

  const adminDb = getAdminDb();

  let result: { equippedItems: EquippedItems; combatPower: number; unequippedItemId: string | null };
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): equippedItems/combatPower와 inventory 서브컬렉션 모두
      // trackProgress/{track} 하위로 이전.
      const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);

      if (itemId) {
        const invSnap = await tx.get(trackProgressRef.collection("inventory").doc(itemId));
        if (!invSnap.exists) {
          throw new Error("ITEM_NOT_FOUND");
        }
        const invData = invSnap.data() as { slot: EquipmentSlot };
        if (invData.slot !== slot) {
          throw new Error("SLOT_MISMATCH");
        }
      }

      const prevItemId = progress.equippedItems[slot];
      const nextEquipped: EquippedItems = { ...progress.equippedItems, [slot]: itemId };

      // combatPower 재계산을 위해 최종 장착 상태의 카탈로그 문서를 전부 읽는다(반드시 쓰기 이전에)
      const equippedIds = Object.values(nextEquipped).filter((id): id is string => !!id);
      const catalogSnaps = await Promise.all(equippedIds.map((id) => tx.get(adminDb.collection("equipment").doc(id))));
      const catalog: Record<string, EquipmentDoc> = {};
      catalogSnaps.forEach((snap, i) => {
        if (snap.exists) catalog[equippedIds[i]] = snap.data() as EquipmentDoc;
      });

      const bonus = computeEquipmentBonus(nextEquipped, catalog);
      const effectiveBaseStats = applyEquipmentBonus(progress.baseStats, bonus);
      const combatPower = computeCombatPower(effectiveBaseStats, progress.traits);

      const next: TrackProgressDoc = { ...progress, equippedItems: nextEquipped, combatPower };
      tx.set(trackProgressRef, next, { merge: true });

      if (itemId) {
        tx.set(trackProgressRef.collection("inventory").doc(itemId), { equipped: true }, { merge: true });
      }
      const unequippedItemId = prevItemId && prevItemId !== itemId ? prevItemId : null;
      if (unequippedItemId) {
        tx.set(trackProgressRef.collection("inventory").doc(unequippedItemId), { equipped: false }, { merge: true });
      }

      return { equippedItems: nextEquipped, combatPower, unequippedItemId };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "ITEM_NOT_FOUND") {
      return NextResponse.json({ error: "보유하지 않은 아이템입니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "SLOT_MISMATCH") {
      return NextResponse.json({ error: "슬롯이 일치하지 않는 아이템입니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
