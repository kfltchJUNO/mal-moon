import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { refineDroplet } from "@/lib/jamo";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { jamoInventoryDocId, TIER_ORDER, type JamoInventoryDoc, type InkDropletDoc, type JamoTier } from "@/types/jamo";

// 정제 1회 = 먹물방울 이만큼 소모. 클라이언트가 소모량을 정하지 않는다(가챠 확률/배치 로직을
// 서버 고정 상수로만 통제 — 4단계 계획 문서 설계 결정 10번).
const DROPLET_COST_PER_REFINE = 3;

interface RefineRequest {
  tier: JamoTier;
}

function isValidBody(body: unknown): body is RefineRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return (TIER_ORDER as string[]).includes(b.tier as string);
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
  const { tier } = body;

  const adminDb = getAdminDb();

  let result: { dropletCount: number; jamoCount: number; jamoDropped: { jamo: string; tier: JamoTier } };
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): inkDroplets/jamoInventory는 trackProgress/{track} 하위로 이전.
      const { trackProgressRef } = await resolveActiveTrackContext(tx, adminDb, uid);
      const dropletRef = trackProgressRef.collection("inkDroplets").doc(tier);

      const dropletSnap = await tx.get(dropletRef);
      const dropletCount = dropletSnap.exists ? (dropletSnap.data() as InkDropletDoc).count : 0;
      if (dropletCount < DROPLET_COST_PER_REFINE) {
        throw new Error("INSUFFICIENT_DROPLETS");
      }

      // 확률 계산은 서버에서만 — 클라이언트는 결과 자모만 받는다
      const refined = refineDroplet(tier);
      const jamoRef = trackProgressRef.collection("jamoInventory").doc(jamoInventoryDocId(refined.tier, refined.jamo));
      const jamoSnap = await tx.get(jamoRef);
      const prevJamoCount = jamoSnap.exists ? (jamoSnap.data() as JamoInventoryDoc).count : 0;

      const nextDropletCount = dropletCount - DROPLET_COST_PER_REFINE;
      const nextJamoCount = prevJamoCount + 1;
      tx.set(dropletRef, { count: nextDropletCount }, { merge: true });
      tx.set(jamoRef, { count: nextJamoCount }, { merge: true });

      return { dropletCount: nextDropletCount, jamoCount: nextJamoCount, jamoDropped: refined };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_DROPLETS") {
      return NextResponse.json({ error: `먹물방울이 부족합니다 (${DROPLET_COST_PER_REFINE}개 필요).` }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
