// 17단계(레이어링 시스템 완전 폐기): 헤어+눈+바디를 레이어로 겹쳐 합성하던 이전 방식
// (CharacterLayeredPreview, Player.ts의 eyeLayer/hairLayer, HAIR_TOP_OFFSET_OVERRIDES 등)을
// 전부 없애고, 모든 레벨 구간(outfitTier 1/2/3)에서 프리셋별 완성형(pre-composited) 단일
// 이미지만 쓰도록 통일했다. 그동안 여러 세션에 걸쳐 반복됐던 정렬 버그(붕 뜬 머리, 이중 눈,
// 피부톤 틴트가 의상까지 물드는 문제 등)가 전부 "서로 다른 원화를 런타임에 좌표 계산으로
// 겹치는" 구조 자체에서 비롯됐던 것 — 완성형 이미지는 애초에 어긋날 부분이 없다.
//
// 12.11단계는 레벨구간3(_3.png)만 raw-assets에 있다고 기록했지만, 17단계 감사 결과
// data/raw-assets/characters/new/에 _1/_2.png도 이미 전부 존재했던 것으로 확인됐다(12.11단계가
// 놓쳤던 부분) — scripts/ingestPresetAssets.ts로 18장(6프리셋×3티어) 전부 인제스트 완료.
// CLAUDE.md "레이어링 시스템 완전 폐기" 결정사항 참고.
import type { Gender, HairStyle, EyeShape } from "@/types/character";
import { findPresetIdByAppearance, type PresetId } from "@/types/character";

export function characterAssetUrl(textureKey: string): string {
  return `/assets/characters/${textureKey}.png`;
}

// {gender}_preset{N}_lv{tier} — public/assets/characters/에 6프리셋×3티어(1~3) 전부 존재.
export function presetTextureKey(presetId: PresetId, outfitTier: number): string {
  const [gender, num] = presetId.split("_");
  const tier = Math.min(3, Math.max(1, Math.round(outfitTier)));
  return `${gender}_preset${num}_lv${tier}`;
}

// gender/hairStyle/eyeShape(=CharacterAppearance의 일부)로 6개 프리셋 중 어느 것인지 역으로
// 찾아 그 프리셋의 완성형 텍스처 키를 반환한다. 12.3단계 이후 모든 캐릭터는 presetId 하나만
// 저장하고(getPresetAppearance(presetId)로 이 세 값을 복원) 매 프리셋이 서로 다른 조합을
// 가지므로 실제 데이터에서는 항상 정확히 하나의 프리셋과 일치한다 — 그럼에도 아주 오래된
// 마이그레이션 이전 데이터 등 예외적인 경우를 대비해, 일치하는 프리셋이 없으면 안전망으로
// "{gender}_clothes_front"(헤어/눈 커스터마이징 없는 기본 완성형 바디, 10.5단계 이전부터
// 존재)로 폴백한다 — 이것도 레이어가 아니라 그 자체로 완결된 단일 이미지다.
export function resolveCharacterTextureKey(
  gender: Gender,
  hairStyle: HairStyle,
  eyeShape: EyeShape,
  outfitTier: number
): string {
  const presetId = findPresetIdByAppearance(gender, hairStyle, eyeShape);
  if (presetId) return presetTextureKey(presetId, outfitTier);
  return `${gender}_clothes_front`;
}

// TownScene/FieldScene/TutorialScene/BattleScene이 씬 부팅 시 필요한 텍스처를 전부 미리
// 로드해두기 위한 키 목록 — 프리셋과 일치하면 3개 티어 전부(레벨업 복장 선물이 세션 도중
// 언제든 일어날 수 있어 즉시 setTexture() 교체가 가능해야 함), 일치하지 않으면 폴백 키 하나.
export function allCharacterTextureKeysFor(gender: Gender, hairStyle: HairStyle, eyeShape: EyeShape): string[] {
  const presetId = findPresetIdByAppearance(gender, hairStyle, eyeShape);
  if (presetId) return [1, 2, 3].map((tier) => presetTextureKey(presetId, tier));
  return [`${gender}_clothes_front`];
}
