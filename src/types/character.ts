// 7단계: 캐릭터 생성/선택 화면. CLAUDE.md "캐릭터 커스터마이징 & 장비 레이어링" 스키마 원안(users/{uid}.appearance
// 단일 필드)을 계정당 3슬롯을 지원하도록 users/{uid}/characters/{characterId} 서브컬렉션으로 바꿔서 구현한다.
// 12.17단계(캐릭터 슬롯 구조 개편)부터: 레벨/골드/장비 등 진행도는 트랙별로 트랙 진행도
// 서브컬렉션(trackProgress)에 담기고, 각 캐릭터는 정확히 하나의 트랙에 묶인다(아래 CharacterDoc.track).
import type { Track } from "@/types/user";

export type Gender = "male" | "female";
// 10.5단계: 헤어/눈 실제 레이어 합성 도입 — 성별당 4종씩(scripts/ingestCharacterAssets.ts가
// public/assets/characters/{gender}_hair_01~04.png, {gender}_eye_01~04.png로 산출) 준비되어
// style1~2에서 style1~4로 확장. 기존 Firestore에 저장된 "style1"/"style2" 문서도 그대로 유효
// (변주 앞 2종에 자연스럽게 대응).
export type HairStyle = "style1" | "style2" | "style3" | "style4";
export type EyeShape = "style1" | "style2" | "style3" | "style4";

export const GENDERS: Gender[] = ["male", "female"];
export const HAIR_STYLES: HairStyle[] = ["style1", "style2", "style3", "style4"];
export const EYE_SHAPES: EyeShape[] = ["style1", "style2", "style3", "style4"];
export const SKIN_TONES = [0, 1, 2, 3];
export const HAIR_COLORS = ["#2b2b2b", "#5a3825", "#8b5a2b", "#c9a86a", "#e8c34a"];

// styleN → public/assets/characters/{gender}_hair_0N.png 파일 번호로 그대로 매핑(N=1~4).
// 표시용 라벨만 실제 스타일 이름(원화 파일명 유래)으로 보여준다 — scripts/ingestCharacterAssets.ts의
// HAIR_STYLE_ORDER/EYE_STYLE_ORDER와 반드시 같은 순서로 유지해야 한다.
export const HAIR_STYLE_LABELS: Record<Gender, Record<HairStyle, string>> = {
  male: { style1: "더벅머리", style2: "땋은머리", style3: "상투머리", style4: "승려풍" },
  female: { style1: "긴머리", style2: "단발", style3: "양갈래", style4: "쪽머리" },
};
export const EYE_SHAPE_LABELS: Record<Gender, Record<EyeShape, string>> = {
  male: { style1: "기본", style2: "자신감", style3: "장난기", style4: "졸린눈" },
  female: { style1: "기본", style2: "날카로운", style3: "졸린눈", style4: "초롱" },
};

export function hairStyleVariant(style: HairStyle): number {
  return Number(style.replace("style", ""));
}
export function eyeShapeVariant(shape: EyeShape): number {
  return Number(shape.replace("style", ""));
}

export interface CharacterAppearance {
  gender: Gender;
  hairStyle: HairStyle;
  eyeShape: EyeShape;
  skinTone: number;
  hairColor: string;
}

// 12.3단계(대규모 확장 1단계): 자유 조합(헤어×눈×피부색×머리색) 방식을 폐기하고, 11.1~12.2단계에서
// 픽셀 단위로 재검증을 마친 조합 6개(성별당 3개)만 프리셋으로 고정한다. 어학원 실사용에서는 조합이
// 늘어날수록 커지는 QA 부담보다, 검증된 조합만 노출하는 안정성을 우선한 결정.
export type PresetId = "male_1" | "male_2" | "male_3" | "female_1" | "female_2" | "female_3";
export const PRESET_IDS: PresetId[] = ["male_1", "male_2", "male_3", "female_1", "female_2", "female_3"];

export const CHARACTER_PRESETS: Record<PresetId, CharacterAppearance> = {
  male_1: { gender: "male", hairStyle: "style1", eyeShape: "style1", skinTone: 0, hairColor: "#2b2b2b" },
  male_2: { gender: "male", hairStyle: "style3", eyeShape: "style3", skinTone: 1, hairColor: "#5a3825" },
  male_3: { gender: "male", hairStyle: "style4", eyeShape: "style2", skinTone: 2, hairColor: "#8b5a2b" },
  female_1: { gender: "female", hairStyle: "style3", eyeShape: "style1", skinTone: 0, hairColor: "#2b2b2b" },
  female_2: { gender: "female", hairStyle: "style2", eyeShape: "style4", skinTone: 1, hairColor: "#5a3825" },
  female_3: { gender: "female", hairStyle: "style1", eyeShape: "style2", skinTone: 2, hairColor: "#c9a86a" },
};

export function getPresetAppearance(presetId: PresetId): CharacterAppearance {
  return CHARACTER_PRESETS[presetId];
}
// 12.11단계(레벨구간3 완성형 캐릭터 이미지): outfitTier=3에서 프리셋별 완성형 텍스처를 쓰려면
// "이 gender/hairStyle/eyeShape 조합이 어느 프리셋인지" 역으로 알아야 한다. 6개 프리셋이 서로
// 다른 gender+hairStyle+eyeShape 조합을 갖도록 정의돼 있어(CHARACTER_PRESETS) 유일하게 결정된다.
export function findPresetIdByAppearance(gender: Gender, hairStyle: HairStyle, eyeShape: EyeShape): PresetId | null {
  return (
    PRESET_IDS.find((id) => {
      const p = CHARACTER_PRESETS[id];
      return p.gender === gender && p.hairStyle === hairStyle && p.eyeShape === eyeShape;
    }) ?? null
  );
}
export function getPresetGender(presetId: PresetId): Gender {
  return CHARACTER_PRESETS[presetId].gender;
}
// 프리셋 카드 UI에 표시할 짧은 설명 — 헤어/눈 라벨 조합("더벅머리 · 기본눈")
export function getPresetLabel(presetId: PresetId): string {
  const appearance = CHARACTER_PRESETS[presetId];
  return `${HAIR_STYLE_LABELS[appearance.gender][appearance.hairStyle]} · ${EYE_SHAPE_LABELS[appearance.gender][appearance.eyeShape]}`;
}

// 캐릭터별 닉네임(신규) — 계정 단위 users/{uid}.nickname(로그인 시 1회, 리더보드/전당에 쓰임)과는
// 별개다. "닉네임/캐릭터 이름 분리" 결정(계정 단위 유지)은 리더보드·인사말처럼 계정 전체를
// 대표하는 값에는 여전히 적용되고, 이 필드는 오직 "계정 안 여러 캐릭터를 구분해서 부르기"
// 용도(슬롯 카드 라벨, NPC 대화 등)로 좁게 추가된 것 — 서버(set-nickname)와 같은 길이 제한 재사용.
export const CHARACTER_NICKNAME_MAX_LENGTH = 12;

// 11단계: 레벨 구간별 복장(자모비 선물 이벤트) — outfitTier가 실제 착용/렌더링에 쓰이는 값이고,
// pendingOutfitTier는 서버가 레벨업 순간 감지해서 채워두는 "아직 선물 연출을 못 본" 대기 상태.
// 자모비 대사가 끝나야 outfitTier로 확정 반영된다(claim-outfit-gift API) — CLAUDE.md 결정사항 참고.
export const OUTFIT_TIER_DEFAULT = 1;

// Firestore `users/{uid}/characters/{characterId}` 문서. 12.3단계부터 개별 외형 필드
// (gender/hairStyle/eyeShape/skinTone/hairColor) 대신 presetId 하나만 저장 —
// getPresetAppearance(presetId)로 언제든 CharacterAppearance 형태로 복원 가능하다. 17단계
// (레이어링 시스템 완전 폐기) 이후 렌더링 파이프라인은 이 CharacterAppearance에서
// gender/hairStyle/eyeShape만 다시 뽑아 findPresetIdByAppearance()로 presetId를 역산하고,
// 프리셋별 완성형 이미지 하나를 그린다(src/lib/characterLayers.ts 참고).
export interface CharacterDoc {
  presetId: PresetId;
  createdAt: number;
  nickname: string;
  outfitTier: number;
  pendingOutfitTier: number | null;
  // 12.17단계: 이 캐릭터가 묶인 트랙 — 슬롯:트랙이 1:1이라 계정 안에서 같은 값이 중복될 수 없다.
  // 첫 캐릭터(슬롯1)는 항상 계정의 배정 트랙(users/{uid}.track)으로 고정, 이후 변경 불가.
  // 마이그레이션 이전 문서엔 필드가 없을 수 있어 소비하는 쪽은 getCharacterTrack()을 거친다.
  track: Track;
}

// 마이그레이션 이전(track 필드 도입 전)에 생성된 캐릭터 문서 대비 폴백 — 그 시점엔 트랙 개념
// 자체가 계정 단위 하나뿐이었으므로 "standard"로 안전하게 폴백한다.
export function getCharacterTrack(character: Pick<CharacterDoc, "track">): Track {
  return character.track ?? "standard";
}

// CLAUDE.md "메인 캐릭터(확정)" — 남 다온/여 소리. 10.5단계부터 hairStyle/eyeShape도 실제
// 레이어(Player.ts, /characters 미리보기)에 반영된다. skinTone/hairColor는 여전히 UI+저장까지만
// (팔레트 스왑용 원본 자산 준비 전이라 렌더링 미반영).
export function getCharacterDisplayName(gender: Gender): string {
  return gender === "female" ? "소리" : "다온";
}

// nickname 필드 도입 전에 생성된 캐릭터 문서(구형)는 이 필드가 없을 수 있어 표시용으로 폴백.
export function getCharacterNickname(character: Pick<CharacterDoc, "presetId" | "nickname">): string {
  return character.nickname?.trim() || getCharacterDisplayName(getPresetGender(character.presetId));
}
