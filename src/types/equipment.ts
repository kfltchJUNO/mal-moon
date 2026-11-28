export type EquipmentSlot = "weapon" | "armor" | "accessory" | "title";
export type EquipmentStatType = "attack" | "defense" | "maxHp" | "maxMp";
// 13단계: 무기(대형 붓) 4단계 등급 이미지가 도입되면서 legendary 추가 — CLAUDE.md "무기 컨셉:
// 대형 붓" 등급별 디테일 표(커먼~레전더리)와 맞춘다. armor/accessory/title은 여전히 common/rare/epic만
// 실제로 시딩돼 있지만, EquipmentRarity 자체는 슬롯 공용 타입이라 legendary도 등급표에 넣어둔다.
export type EquipmentRarity = "common" | "rare" | "epic" | "legendary";

export const EQUIPMENT_SLOTS: EquipmentSlot[] = ["weapon", "armor", "accessory", "title"];

// 칭호(title) 장착 시 캐릭터 postFX 글로우 색상 — 등급별 차등(Phaser 0xRRGGBB)
export const EQUIPMENT_RARITY_COLORS: Record<EquipmentRarity, number> = {
  common: 0xffffff,
  rare: 0x4da6ff,
  epic: 0xc084fc,
  legendary: 0xffd700,
};

// Firestore `equipment/{itemId}` 카탈로그 — 공개 읽기, 강화(upgradeLevel 변경)는 4단계+ 범위라
// 지금은 시딩 시점 값(항상 0)에서 바뀌지 않는다.
export interface EquipmentDoc {
  name: string;
  slot: EquipmentSlot;
  rarity: EquipmentRarity;
  statType: EquipmentStatType;
  statValue: number;
  upgradeLevel: number;
}

// Firestore `users/{uid}/inventory/{itemId}` — 문서 ID가 곧 equipment 카탈로그 ID.
// 같은 아이템 중복 소지는 모델링하지 않는다(CLAUDE.md 스키마에 별도 인스턴스 ID가 없음).
export interface InventoryItemDoc {
  acquiredAt: string;
  equipped: boolean;
  slot: EquipmentSlot;
}
