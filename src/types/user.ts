import { computeCombatPower } from "@/lib/combatPower";
import type { EquipmentSlot } from "@/types/equipment";

export interface Traits {
  luck: number;
  speed: number;
  focus: number;
  vitality: number;
}

export type EquippedItems = Record<EquipmentSlot, string | null>;

export interface UserSettings {
  bgmVolume: number; // 0~1
  bgmMuted: boolean;
  sfxVolume: number; // 0~1
  sfxMuted: boolean;
}

// 12.3단계(대규모 확장 1단계): 어학원 반 편성처럼 학생별 학습 트랙을 구분하기 위한 신규 필드.
// "standard"가 지금까지의 콘텐츠 그대로 유지되는 트랙이라 기본값으로 삼는다. 이번 단계는 스키마와
// 마이그레이션만 — 트랙별 실제 콘텐츠 분기(문제 유형/자모 티어 제한 등)는 다음 세션에서 진행.
// "writing"은 아직 화면/기능이 없는 값만 존재하는 플레이스홀더.
export type Track = "absoluteBeginner" | "standard" | "writing";
export const TRACKS: Track[] = ["absoluteBeginner", "standard", "writing"];
// 관리자 화면(roster)/캐릭터 생성 화면 등 여러 곳에서 같은 한국어 라벨이 필요해 여기 하나로
// 모아둔다(12.17단계 캐릭터 슬롯 구조 개편 때 admin/roster/page.tsx의 로컬 상수와 중복되던 걸 통합).
export const TRACK_LABELS: Record<Track, string> = {
  absoluteBeginner: "왕초보",
  standard: "표준",
  writing: "글쓰기",
};

// Firestore `users/{uid}` 문서
export interface UserDoc {
  level: number;
  exp: number;
  gold: number;
  baseStats: {
    attack: number;
    defense: number;
    maxHp: number;
    maxMp: number;
  };
  traits: Traits;
  traitPoints: number;
  skillPoints: number;
  learnedSkills: Record<string, number>;
  combatPower: number;
  equippedItems: EquippedItems;
  settings: UserSettings;
  completedWordChallengeIds: string[];
  nickname: string | null;
  activeCharacterId: string | null;
  discriminator: string | null; // 닉네임 뒤에 붙는 4자리 숫자 — 닉네임 자체는 중복 허용, 표시는 "닉네임#1234"
  wordsCreatedCount: number; // 자모 챌린지(단어 조합) 완료마다 증가 — 명예의 전당 "단어왕" 기준
  hasSeenIntro: boolean; // 세계관 컷신 시청 여부 — true면 /play 진입 시 자동 재생 안 함
  track: Track;
  // 12.18단계: 아이디/비밀번호 로그인으로 가입한 계정의 "아이디"(usernames/{username}→uid
  // 매핑과 1:1). 구글/기존 이메일 로그인 계정은 계속 null — 로그인 방식 자체가 계정을
  // 구분하지 않으므로(같은 users/{uid} 스키마 공유) 표시용/향후 조회용으로만 쓰인다.
  username: string | null;
}

export function createDefaultUserDoc(): UserDoc {
  const baseStats = {
    attack: 10,
    defense: 5,
    maxHp: 50,
    maxMp: 10,
  };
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
    settings: { bgmVolume: 0.5, bgmMuted: false, sfxVolume: 0.7, sfxMuted: false },
    completedWordChallengeIds: [],
    nickname: null,
    activeCharacterId: null,
    discriminator: null,
    wordsCreatedCount: 0,
    hasSeenIntro: false,
    track: "standard",
    username: null,
  };
}

// Firestore에서 읽은 유저 문서를 기본값과 병합한다. 스키마에 필드가 추가될 때마다
// 그 이전에 만들어진 문서에는 해당 필드가 아예 없으므로(undefined), 매번 이렇게
// 정규화하지 않으면 traits.luck 같은 접근에서 바로 TypeError가 난다.
export function normalizeUserDoc(data: Partial<UserDoc> | undefined): UserDoc {
  const defaults = createDefaultUserDoc();
  if (!data) return defaults;
  return {
    ...defaults,
    ...data,
    baseStats: { ...defaults.baseStats, ...data.baseStats },
    traits: { ...defaults.traits, ...data.traits },
    learnedSkills: { ...defaults.learnedSkills, ...data.learnedSkills },
    equippedItems: { ...defaults.equippedItems, ...data.equippedItems },
    settings: { ...defaults.settings, ...data.settings },
    completedWordChallengeIds: data.completedWordChallengeIds ?? defaults.completedWordChallengeIds,
  };
}
