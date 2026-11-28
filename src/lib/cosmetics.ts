// 23단계(꾸미기 아이템): 능력치가 전혀 없는 외형 아이템 — 전투력/보상에 영향 없음(돈·노력으로 강해지는
// 구조를 피함). 캐릭터 그림(프리셋별 완성 이미지, 17단계)에 겹쳐 그리면 예전의 정렬 버그가 다시 생기므로,
// 캐릭터와 위치를 맞출 필요가 없는 것만 다룬다: 따라다니는 펫(별도 그림)과 발밑 오라(코드로 그림).
// 방물장수(첫마을)가 골드로 판다 — 서버(/api/cosmetics/*)가 이 목록으로 가격/종류를 검증한다.
export type CosmeticSlot = "pet" | "aura";

export interface CosmeticDef {
  id: string;
  slot: CosmeticSlot;
  name: string;
  description: string;
  price: number;
  // 펫: 기존 자산을 작게 재사용(새 그림 없음). 오라: 색만 다른 방사형 빛.
  textureKey?: string;
  textureUrl?: string;
  color?: number;
}

export const COSMETICS: CosmeticDef[] = [
  {
    id: "pet_ink_drop",
    slot: "pet",
    name: "먹물 방울이",
    description: "먹물 불가사리에서 떨어져 나와 길을 잃은 착한 먹물 방울",
    price: 300,
    textureKey: "ink_droplet_beginner",
    textureUrl: "/assets/monsters/ink_droplet_beginner.png",
  },
  {
    id: "pet_moon_rabbit",
    slot: "pet",
    name: "꼬마 달토끼",
    description: "떼쓰기를 그만두고 졸졸 따라다니기로 한 달토끼",
    price: 400,
    textureKey: "monster_common_ttejaengi_daltokki",
    textureUrl: "/assets/monsters/monster_common_ttejaengi_daltokki.png",
  },
  {
    id: "pet_little_jamobi",
    slot: "pet",
    name: "꼬마 자모비",
    description: "자모 조각 몇 개가 모여 태어난 자모비의 막내",
    price: 600,
    textureKey: "jamobi_idle",
    textureUrl: "/assets/npcs/jamobi_idle.png",
  },
  { id: "aura_blossom", slot: "aura", name: "벚꽃 빛", description: "발밑에 은은하게 피어나는 분홍 빛", price: 200, color: 0xf9a8d4 },
  { id: "aura_moonlight", slot: "aura", name: "달빛", description: "달빛나루의 물빛을 닮은 푸른 빛", price: 250, color: 0x93c5fd },
  { id: "aura_gold", slot: "aura", name: "금빛", description: "훈민의 눈처럼 반짝이는 금빛", price: 400, color: 0xfcd34d },
];

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = { pet: "펫", aura: "오라" };

export function findCosmetic(id: string): CosmeticDef | undefined {
  return COSMETICS.find((c) => c.id === id);
}

export type EquippedCosmetics = Record<CosmeticSlot, string | null>;
export const EMPTY_EQUIPPED_COSMETICS: EquippedCosmetics = { pet: null, aura: null };
