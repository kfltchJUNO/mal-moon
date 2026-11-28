import type { EquipmentDoc } from "@/types/equipment";
import type { EquippedItems } from "@/types/user";

interface BaseStatsInput {
  attack: number;
  defense: number;
  maxHp: number;
  maxMp: number;
}

// 강화(upgradeLevel)는 4단계+ 정식 시스템 전까지는 시딩 값(항상 0)에서 안 바뀌지만,
// 나중에 강화가 생겼을 때 바로 반영되도록 지금부터 스케일 공식을 넣어둔다 — placeholder.
function scaledStatValue(item: EquipmentDoc): number {
  return item.statValue * (1 + item.upgradeLevel * 0.1);
}

// 장착 중인 슬롯들의 카탈로그 데이터를 합산해 baseStats에 더할 보너스를 계산
export function computeEquipmentBonus(
  equippedItems: EquippedItems,
  catalog: Record<string, EquipmentDoc>
): Partial<BaseStatsInput> {
  const bonus: Partial<BaseStatsInput> = {};
  for (const itemId of Object.values(equippedItems)) {
    if (!itemId) continue;
    const item = catalog[itemId];
    if (!item) continue;
    bonus[item.statType] = (bonus[item.statType] ?? 0) + scaledStatValue(item);
  }
  return bonus;
}

export function applyEquipmentBonus(baseStats: BaseStatsInput, bonus: Partial<BaseStatsInput>): BaseStatsInput {
  return {
    attack: Math.round(baseStats.attack + (bonus.attack ?? 0)),
    defense: Math.round(baseStats.defense + (bonus.defense ?? 0)),
    maxHp: Math.round(baseStats.maxHp + (bonus.maxHp ?? 0)),
    maxMp: Math.round(baseStats.maxMp + (bonus.maxMp ?? 0)),
  };
}
