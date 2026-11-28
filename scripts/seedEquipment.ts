// 장비 카탈로그 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:equipment
// 상점/가챠(4단계+)가 아직 없어서 실제 획득 경로가 없다 — 3단계 UI 패널 검증용 최소 카탈로그.
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import type { EquipmentDoc } from "../src/types/equipment";

const CATALOG: Record<string, EquipmentDoc> = {
  // 13단계: 실제 붓 이미지(등급별 4종)가 인제스트되면서, 세계관과 안 맞던 기존 "검" 테마 명칭을
  // CLAUDE.md "무기 컨셉: 대형 붓" 등급별 디테일 표(붓대 재질 기준)에 맞춰 교체 — 문서 ID는
  // 기존 인벤토리/장착 참조를 깨지 않도록 그대로 유지, name 필드만 갱신. epic/legendary 2종 신규.
  weapon_wood_sword: {
    name: "소박한 나무 붓",
    slot: "weapon",
    rarity: "common",
    statType: "attack",
    statValue: 3,
    upgradeLevel: 0,
  },
  weapon_iron_sword: {
    name: "옻칠된 검은 붓",
    slot: "weapon",
    rarity: "rare",
    statType: "attack",
    statValue: 6,
    upgradeLevel: 0,
  },
  weapon_epic_brush: {
    name: "자개 장식 붓",
    slot: "weapon",
    rarity: "epic",
    statType: "attack",
    statValue: 10,
    upgradeLevel: 0,
  },
  weapon_legendary_brush: {
    name: "옥금 장식 대형붓",
    slot: "weapon",
    rarity: "legendary",
    statType: "attack",
    statValue: 16,
    upgradeLevel: 0,
  },
  armor_cloth_robe: { name: "무명 도포", slot: "armor", rarity: "common", statType: "defense", statValue: 2, upgradeLevel: 0 },
  armor_leather_armor: { name: "가죽 갑옷", slot: "armor", rarity: "rare", statType: "defense", statValue: 5, upgradeLevel: 0 },
  accessory_focus_ring: { name: "집중의 반지", slot: "accessory", rarity: "common", statType: "maxMp", statValue: 3, upgradeLevel: 0 },
  accessory_vitality_amulet: { name: "활력의 부적", slot: "accessory", rarity: "rare", statType: "maxHp", statValue: 8, upgradeLevel: 0 },
  title_novice: { name: "칭호: 초심자", slot: "title", rarity: "common", statType: "attack", statValue: 1, upgradeLevel: 0 },
  title_veteran: { name: "칭호: 노련한 사냥꾼", slot: "title", rarity: "rare", statType: "defense", statValue: 2, upgradeLevel: 0 },
};

async function seed() {
  const adminDb = getAdminDb();
  const batch = adminDb.batch();

  for (const [itemId, doc] of Object.entries(CATALOG)) {
    batch.set(adminDb.collection("equipment").doc(itemId), doc, { merge: true });
  }

  await batch.commit();
  console.log(`[seed] 완료: equipment 컬렉션에 ${Object.keys(CATALOG).length}개 문서 업로드`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
