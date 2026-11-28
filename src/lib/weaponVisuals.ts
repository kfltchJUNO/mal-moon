import type { EquipmentRarity } from "@/types/equipment";

// 13단계: 대형 붓 무기 등급별 시각 자산/연출 lookup — CLAUDE.md "무기 컨셉: 대형 붓" 등급별
// 디테일 표(붓대 재질/먹물 색상/장식)를 그대로 코드화했다. 무기는 등급이 곧 시각 정체성이라
// (같은 슬롯에 아이템이 몇 개든 등급이 같으면 같은 그림) EquipmentDoc에 개별 icon 필드를 추가하는
// 대신 rarity로만 조회하는 순수 lookup으로 뒀다 — 인벤토리/장비 패널(React)과 BattleScene(Phaser)
// 양쪽이 이 표 하나만 공유하면 된다.
export interface WeaponRarityVisual {
  label: string;
  iconUrl: string;
  // 붓 궤적(먹물) 기본색 — 비크리티컬 공격 시. 크리티컬은 기존 설계대로 금색 강조를 그대로 유지.
  inkColor: number;
  // 타격 반짝이(spawnHitSparkle) 파티클 색상 — 크리티컬 여부와 무관하게 무기 등급으로 고정.
  sparkColors: number[];
  // 타격 파티클 개수 배율 — 크리티컬 배수(SPARK_COUNT_CRITICAL 등)에 곱해서 적용.
  sparkCountMultiplier: number;
}

export const WEAPON_RARITY_VISUALS: Record<EquipmentRarity, WeaponRarityVisual> = {
  common: {
    label: "커먼",
    iconUrl: "/assets/weapons/brush_common.png",
    inkColor: 0x9a9a9a, // 흐린 회색 먹물
    sparkColors: [0xcccccc, 0xffffff],
    sparkCountMultiplier: 1,
  },
  rare: {
    label: "레어",
    iconUrl: "/assets/weapons/brush_rare.png",
    inkColor: 0x3a3a52, // 진한 먹색(옻칠된 검은 붓대 + 은장식 느낌으로 살짝 푸른 회색 섞음)
    sparkColors: [0xc0c0d8, 0xffffff],
    sparkCountMultiplier: 1.2,
  },
  epic: {
    label: "에픽",
    iconUrl: "/assets/weapons/brush_epic.png",
    inkColor: 0x4f7cff, // 푸른빛 도는 먹물
    sparkColors: [0x4f7cff, 0x9fd8ff, 0xffffff],
    sparkCountMultiplier: 1.5,
  },
  legendary: {
    label: "레전더리",
    iconUrl: "/assets/weapons/brush_legendary.png",
    inkColor: 0xffd700, // 금빛 먹물
    sparkColors: [0xffd700, 0xff9d3d, 0xffffff, 0xc084fc], // 금빛+무지개빛 힌트(보라 섞음)
    sparkCountMultiplier: 2,
  },
};

export function weaponTextureKey(rarity: EquipmentRarity): string {
  return `brush_${rarity}`;
}
