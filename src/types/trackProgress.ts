// 12.17단계(캐릭터 슬롯 구조 개편 1단계): 레벨/골드/장비 등 진행도를 트랙별로 분리하기 위한
// 신규 서브컬렉션 users/{uid}/trackProgress/{track}. users/{uid} 루트에 있던 필드 중
// "계정 전체에 걸친 설정/신원"이 아니라 "플레이 진행에 따라 바뀌는 값"만 이쪽으로 옮긴다 —
// settings/nickname/activeCharacterId/discriminator/hasSeenIntro/track은 계정 단위 그대로
// users/{uid} 루트에 남는다(UserDoc 참고).
//
// 과도기 상태(중요): 이번 단계는 스키마+마이그레이션+캐릭터 생성/전환 화면까지만이고, 전투/자모/
// 장비 등 개별 API는 여전히 users/{uid} 루트를 그대로 읽고 쓴다 — 이 문서는 다음 세션("API 전환")
// 전까지는 실제 게임플레이에 쓰이지 않고, 캐릭터 생성/전환 시점에 준비만 되는 상태다.
// CLAUDE.md "캐릭터 슬롯 구조 개편" 결정사항 참고.
//
// jamoInventory/inkDroplets(자모 인벤토리/먹물방울)와 inventory(장비 인벤토리)는 지금
// users/{uid} 바로 아래의 별도 서브컬렉션이다 — "루트 필드"가 아니라 항목별 개별 문서 구조라
// (자모 인벤토리는 티어당 최대 수십 개 문서) 이 문서 하나의 필드로 욱여넣을 수 없고, 옮기려면
// 그 컬렉션을 읽고 쓰는 모든 API(jamo/*, quickBattle/*, battle/result 등)를 함께 바꿔야 한다 —
// 그 작업 자체가 다음 세션 범위(API 전환)라 이번 세션에서는 건드리지 않는다.
import { computeCombatPower } from "@/lib/combatPower";
import { EMPTY_EQUIPPED_COSMETICS, type EquippedCosmetics } from "@/lib/cosmetics";
import type { EquippedItems, Traits } from "@/types/user";

export interface TrackProgressBaseStats {
  attack: number;
  defense: number;
  maxHp: number;
  maxMp: number;
}

// Firestore `users/{uid}/trackProgress/{track}` 문서
export interface TrackProgressDoc {
  level: number;
  exp: number;
  gold: number;
  baseStats: TrackProgressBaseStats;
  traits: Traits;
  traitPoints: number;
  skillPoints: number;
  learnedSkills: Record<string, number>;
  combatPower: number;
  equippedItems: EquippedItems;
  completedWordChallengeIds: string[];
  wordsCreatedCount: number;
  // 15단계(도전 과제/도감): 네임드(battle/result 승리)+커먼몹(quickBattle 승리) 처치 누적 수 —
  // "monstersDefeated" 업적 조건과 도감의 "발견한 종" 여부 판정 둘 다에 쓰인다. 미니몹(먹물 알갱이)은
  // 세계관상 "몬스터"가 아니라 파편이고 클릭 한 번으로 끝나는 파밍 성격이 강해 카운트에서 제외
  // (CLAUDE.md 결정사항 참고).
  monstersDefeatedCount: number;
  // 23단계(꾸미기 아이템): 방물장수에게 산 꾸미기 아이템과 착용 중인 것(능력치 없음). 골드가 트랙별이라
  // 꾸미기도 트랙별로 둔다. 기존 문서엔 필드가 없어 normalize에서 빈 값으로 채운다.
  ownedCosmetics: string[];
  equippedCosmetics: EquippedCosmetics;
}

export function createDefaultTrackProgressDoc(): TrackProgressDoc {
  const baseStats: TrackProgressBaseStats = { attack: 10, defense: 5, maxHp: 50, maxMp: 10 };
  const traits: Traits = { luck: 0, speed: 0, focus: 0, vitality: 0 };
  return {
    level: 1,
    exp: 0,
    gold: 0,
    baseStats,
    traits,
    traitPoints: 0,
    skillPoints: 0,
    learnedSkills: {},
    combatPower: computeCombatPower(baseStats, traits),
    equippedItems: { weapon: null, armor: null, accessory: null, title: null },
    completedWordChallengeIds: [],
    wordsCreatedCount: 0,
    monstersDefeatedCount: 0,
    ownedCosmetics: [],
    equippedCosmetics: { ...EMPTY_EQUIPPED_COSMETICS },
  };
}

// Firestore에서 읽은 트랙 진행도 문서를 기본값과 병합한다(normalizeUserDoc과 동일 패턴) —
// 12.18단계 캐릭터 초상 HUD가 클라이언트에서 이 문서를 직접 읽어 레벨을 표시할 때 쓴다.
export function normalizeTrackProgressDoc(data: Partial<TrackProgressDoc> | undefined): TrackProgressDoc {
  const defaults = createDefaultTrackProgressDoc();
  if (!data) return defaults;
  return {
    ...defaults,
    ...data,
    baseStats: { ...defaults.baseStats, ...data.baseStats },
    traits: { ...defaults.traits, ...data.traits },
    learnedSkills: { ...defaults.learnedSkills, ...data.learnedSkills },
    equippedItems: { ...defaults.equippedItems, ...data.equippedItems },
    completedWordChallengeIds: data.completedWordChallengeIds ?? defaults.completedWordChallengeIds,
    ownedCosmetics: data.ownedCosmetics ?? defaults.ownedCosmetics,
    equippedCosmetics: { ...defaults.equippedCosmetics, ...data.equippedCosmetics },
  };
}

// 정규화된 UserDoc(또는 그 상위 집합)에서 트랙 진행도에 해당하는 필드만 뽑아낸다 —
// 마이그레이션 스크립트 전용 헬퍼. monstersDefeatedCount(15단계 신규 필드)는 UserDoc 루트엔
// 애초에 존재한 적이 없는 필드라(레거시 데이터에 없음) 항상 0에서 새로 시작한다.
export function extractTrackProgressFromUserDoc(
  user: Omit<TrackProgressDoc, "monstersDefeatedCount" | "ownedCosmetics" | "equippedCosmetics">
): TrackProgressDoc {
  return {
    level: user.level,
    exp: user.exp,
    gold: user.gold,
    baseStats: user.baseStats,
    traits: user.traits,
    traitPoints: user.traitPoints,
    skillPoints: user.skillPoints,
    learnedSkills: user.learnedSkills,
    combatPower: user.combatPower,
    equippedItems: user.equippedItems,
    completedWordChallengeIds: user.completedWordChallengeIds,
    wordsCreatedCount: user.wordsCreatedCount,
    monstersDefeatedCount: 0,
    ownedCosmetics: [],
    equippedCosmetics: { ...EMPTY_EQUIPPED_COSMETICS },
  };
}
