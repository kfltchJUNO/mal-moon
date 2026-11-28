import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/firebaseAdmin";
import { resolveActiveTrackContext } from "@/lib/activeTrackProgress";
import { jamoInventoryDocId, TIER_ORDER, type JamoInventoryDoc, type InkDropletDoc, type JamoTier } from "@/types/jamo";

// 같은 자모를 이 개수 초과분부터 먹물방울로 전환 가능. "예약(진행 중인 챌린지)" 개념은 없음 —
// 사용자 결정에 따라 임계치 하나로만 판단(4단계 계획 문서 Context 참고).
const KEEP_THRESHOLD = 5;

interface ConvertRequest {
  tier: JamoTier;
  jamo: string;
  amount: number;
}

function isValidBody(body: unknown): body is ConvertRequest {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  if (!(TIER_ORDER as string[]).includes(b.tier as string)) return false;
  if (typeof b.jamo !== "string" || b.jamo.length === 0) return false;
  return typeof b.amount === "number" && Number.isInteger(b.amount) && b.amount > 0;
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
  const { tier, jamo, amount } = body;

  const adminDb = getAdminDb();

  let result: { jamoCount: number; dropletCount: number };
  try {
    result = await adminDb.runTransaction(async (tx) => {
      // 12.19단계(API 전환): jamoInventory/inkDroplets는 trackProgress/{track} 하위로 이전.
      const { trackProgressRef } = await resolveActiveTrackContext(tx, adminDb, uid);
      const jamoRef = trackProgressRef.collection("jamoInventory").doc(jamoInventoryDocId(tier, jamo));
      const dropletRef = trackProgressRef.collection("inkDroplets").doc(tier);

      const [jamoSnap, dropletSnap] = await Promise.all([tx.get(jamoRef), tx.get(dropletRef)]);
      const jamoCount = jamoSnap.exists ? (jamoSnap.data() as JamoInventoryDoc).count : 0;
      const dropletCount = dropletSnap.exists ? (dropletSnap.data() as InkDropletDoc).count : 0;

      const excess = Math.max(0, jamoCount - KEEP_THRESHOLD);
      if (amount > excess) {
        throw new Error("INSUFFICIENT_EXCESS");
      }

      const nextJamoCount = jamoCount - amount;
      const nextDropletCount = dropletCount + amount;
      tx.set(jamoRef, { count: nextJamoCount }, { merge: true });
      tx.set(dropletRef, { count: nextDropletCount }, { merge: true });

      return { jamoCount: nextJamoCount, dropletCount: nextDropletCount };
    });
  } catch (err) {
    if (err instanceof Error && err.message === "INSUFFICIENT_EXCESS") {
      return NextResponse.json({ error: `여분이 부족합니다 (같은 자모 ${KEEP_THRESHOLD}개 초과분만 전환 가능).` }, { status: 400 });
    }
    if (err instanceof Error && err.message === "NO_ACTIVE_CHARACTER") {
      return NextResponse.json({ error: "활성 캐릭터가 없습니다." }, { status: 400 });
    }
    throw err;
  }

  return NextResponse.json(result);
}
