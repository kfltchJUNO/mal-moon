// 서버 전용: 전투/처치 API가 "클라이언트가 말하는 몬스터"가 아니라 maps/{mapId} 문서의 실제
// 스폰 데이터로 몬스터 레벨·드랍 티어·종류를 결정하도록 하는 공용 헬퍼. 예전엔 monsterLevel/
// jamoDropTier/monsterType을 클라이언트 값 그대로 받아서, 요청 하나로 최상급 자모나 고레벨 보상을
// 마음대로 만들어낼 수 있었다.
import type { DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import type { MapDoc, MapSpawnPoint, MonsterTier } from "@/types/map";
import type { VocabItem } from "@/types/vocab";
import { SPAWN_KILL_COOLDOWN_MS, spawnKey } from "./spawnRules";

export class GameRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// 맵/어휘 카탈로그는 시딩 스크립트로만 바뀌는 데이터라, 요청마다 Firestore를 읽지 않고 서버
// 인스턴스 메모리에 잠깐 캐시한다(재시딩 후 최대 TTL만큼 늦게 반영될 수 있음).
const CATALOG_CACHE_TTL_MS = 60_000;
const mapCache = new Map<string, { doc: MapDoc | null; loadedAt: number }>();
let answerCache: { answers: Map<string, Set<string>>; loadedAt: number } | null = null;

const MAP_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

async function loadMapDoc(adminDb: Firestore, mapId: string): Promise<MapDoc | null> {
  const cached = mapCache.get(mapId);
  if (cached && Date.now() - cached.loadedAt < CATALOG_CACHE_TTL_MS) return cached.doc;
  const snap = await adminDb.collection("maps").doc(mapId).get();
  const doc = snap.exists ? (snap.data() as MapDoc) : null;
  mapCache.set(mapId, { doc, loadedAt: Date.now() });
  return doc;
}

export interface ResolvedSpawn {
  mapId: string;
  spawnIndex: number;
  requiredLevel: number;
  point: MapSpawnPoint;
}

// 트랜잭션 밖에서 호출(맵 문서는 경합 대상이 아닌 카탈로그) — 레벨 게이팅은 트랜잭션 안에서
// 활성 트랙 진행도를 읽은 뒤 assertSpawnAccessible()로 따로 확인한다.
export async function resolveSpawn(
  adminDb: Firestore,
  mapId: unknown,
  spawnIndex: unknown,
  expectedTier: MonsterTier
): Promise<ResolvedSpawn> {
  if (typeof mapId !== "string" || !MAP_ID_PATTERN.test(mapId)) {
    throw new GameRequestError("잘못된 맵입니다.", 400);
  }
  if (typeof spawnIndex !== "number" || !Number.isInteger(spawnIndex) || spawnIndex < 0) {
    throw new GameRequestError("잘못된 몬스터입니다.", 400);
  }
  const map = await loadMapDoc(adminDb, mapId);
  const point = map?.spawnPoints[spawnIndex];
  if (!map || !point) {
    throw new GameRequestError("존재하지 않는 몬스터입니다.", 404);
  }
  if (point.monsterTier !== expectedTier) {
    throw new GameRequestError("이 방식으로 싸울 수 없는 몬스터입니다.", 400);
  }
  return { mapId, spawnIndex, requiredLevel: map.requiredLevel, point };
}

export function assertSpawnAccessible(spawn: ResolvedSpawn, playerLevel: number) {
  if (playerLevel < spawn.requiredLevel) {
    throw new GameRequestError(`아직 들어갈 수 없는 사냥터입니다 (레벨 ${spawn.requiredLevel} 필요).`, 403);
  }
}

// 스폰 포인트별 마지막 처치 시각 — 한 몬스터를 리스폰 시간보다 빨리 반복 처치하는 요청을 막는다.
// 계정 단위(트랙 무관): comboState와 같은 이유로 진행도가 아니라 부정행위 방지용 서버 상태다.
export function spawnKillsRef(adminDb: Firestore, uid: string): DocumentReference {
  return adminDb.collection("users").doc(uid).collection("fieldState").doc("spawnKills");
}

export async function assertSpawnNotOnCooldown(
  tx: Transaction,
  killsRef: DocumentReference,
  spawn: ResolvedSpawn,
  now: number
) {
  const snap = await tx.get(killsRef);
  const kills = (snap.data()?.kills ?? {}) as Record<string, number>;
  const lastKilledAt = kills[spawnKey(spawn.mapId, spawn.spawnIndex)];
  if (lastKilledAt && now - lastKilledAt < SPAWN_KILL_COOLDOWN_MS) {
    throw new GameRequestError("아직 다시 나타나지 않은 몬스터입니다.", 429);
  }
}

export function markSpawnKilled(tx: Transaction, killsRef: DocumentReference, spawn: ResolvedSpawn, now: number) {
  tx.set(killsRef, { kills: { [spawnKey(spawn.mapId, spawn.spawnIndex)]: now } }, { merge: true });
}

// 문제 정답 판정을 서버에서 다시 한다. 문서 ID는 word와 다를 수 있고(grayscale_사과 등),
// 같은 word가 여러 문서에 있을 수 있어(표준/왕초보 "사과") word별 정답 집합으로 모은다.
async function loadAnswerIndex(adminDb: Firestore): Promise<Map<string, Set<string>>> {
  if (answerCache && Date.now() - answerCache.loadedAt < CATALOG_CACHE_TTL_MS) return answerCache.answers;
  const snap = await adminDb.collection("vocabulary_items").get();
  const answers = new Map<string, Set<string>>();
  snap.docs.forEach((d) => {
    const item = d.data() as VocabItem;
    if (!answers.has(item.word)) answers.set(item.word, new Set());
    answers.get(item.word)!.add(item.answer);
  });
  answerCache = { answers, loadedAt: Date.now() };
  return answers;
}

// 관리자가 문제를 고친 직후(22단계) 이 서버 인스턴스의 정답 캐시를 비운다 — 다른 인스턴스는 최대
// CATALOG_CACHE_TTL_MS 뒤에 자연히 갱신된다.
export function invalidateAnswerCache() {
  answerCache = null;
}

export interface AnswerChecker {
  isKnownItem(itemId: string): boolean;
  isCorrect(itemId: string, choice: string | null): boolean;
}

export async function loadAnswerChecker(adminDb: Firestore): Promise<AnswerChecker> {
  const index = await loadAnswerIndex(adminDb);
  return {
    isKnownItem: (itemId) => index.has(itemId),
    isCorrect: (itemId, choice) => choice !== null && (index.get(itemId)?.has(choice) ?? false),
  };
}
