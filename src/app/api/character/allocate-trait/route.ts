import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { computeCombatPower } from "@/lib/combatPower";
import { applyEquipmentBonus, computeEquipmentBonus } from "@/lib/equipment";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import type { EquipmentDoc } from "@/types/equipment";
import type { Traits } from "@/types/user";
import type { TrackProgressDoc } from "@/types/trackProgress";

const VALID_TRAITS: (keyof Traits)[] = ["luck", "speed", "focus", "vitality"];

interface AllocateTraitRequest {
  trait: keyof Traits;
}

function isValidBody(body: unknown): body is AllocateTraitRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.trait === "string" && (VALID_TRAITS as string[]).includes(b.trait);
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
  const { trait } = body;

  const adminDb = getAdminDb();

  let updated: TrackProgressDoc;
  try {
    updated = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): traits/traitPoints/combatPower는 trackProgress/{track}에서 관리.
      const { trackProgressRef, progress } = await resolveActiveTrackContext(tx, adminDb, uid);

      if (progress.traitPoints <= 0) {
        throw new Error("NO_TRAIT_POINTS");
      }

      const traits: Traits = { ...progress.traits, [trait]: progress.traits[trait] + 1 };

      const equippedIds = Object.values(progress.equippedItems).filter((id): id is string => !!id);
      const catalogSnaps = await Promise.all(equippedIds.map((id) => tx.get(adminDb.collection("equipment").doc(id))));
      const catalog: Record<string, EquipmentDoc> = {};
      catalogSnaps.forEach((snap, i) => {
        if (snap.exists) catalog[equippedIds[i]] = snap.data() as EquipmentDoc;
      });
      const bonus = computeEquipmentBonus(progress.equippedItems, catalog);
      const effectiveBaseStats = applyEquipmentBonus(progress.baseStats, bonus);

      const next: TrackProgressDoc = {
        ...progress,
        traits,
        traitPoints: progress.traitPoints - 1,
        combatPower: computeCombatPower(effectiveBaseStats, traits),
      };
      tx.set(trackProgressRef, next, { merge: true });
      return next;
    });
  } catch (err) {
    if (err instanceof Error && err.message === "NO_TRAIT_POINTS") {
      return NextResponse.json({ error: "분배 가능한 특성 포인트가 없습니다." }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json({
    traits: updated.traits,
    traitPoints: updated.traitPoints,
    combatPower: updated.combatPower,
  });
}
