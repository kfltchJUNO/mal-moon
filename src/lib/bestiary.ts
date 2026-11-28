// 15단계(도감) — 지금까지 실제로 사냥터에 배치된(seedMap.ts) 몬스터 종 목록. 최상급(시련의 탑)
// 몬스터(monster_tier4_*)는 아직 어떤 맵에도 스폰되지 않아(영원히 미수집 상태가 되는 항목을
// 도감에 넣는 건 동기부여가 아니라 좌절만 준다) 의도적으로 제외 — 시련의 탑이 실제로 구현되면
// 그때 추가.
//
// 이름은 CLAUDE.md "사냥터별 몬스터" 문서 + ingest 스크립트들의 매핑을 그대로 재사용.
// 서버(API route)와 클라이언트(도감 UI) 양쪽에서 import하므로 Phaser 의존성 없는 순수 데이터 모듈.
export interface BestiaryEntry {
  monsterType: string;
  name: string;
  tier: "named" | "common";
}

export const MONSTER_BESTIARY: BestiaryEntry[] = [
  { monsterType: "monster_tier1_ttejaengi_daltokki", name: "떼쟁이 달토끼", tier: "named" },
  { monsterType: "monster_tier1_saenaegi_dokkaebi", name: "새내기 도깨비", tier: "named" },
  { monsterType: "monster_tier2_gilireun_gumiho", name: "길잃은 구미호", tier: "named" },
  { monsterType: "monster_tier2_jangnankkureogi_jangseung", name: "장난꾸러기 장승", tier: "named" },
  { monsterType: "monster_tier3_bawi_sansillyeong", name: "바위 산신령", tier: "named" },
  { monsterType: "monster_tier3_gaeeureun_jeoseungsaja", name: "게으른 저승사자", tier: "named" },
  { monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", tier: "common" },
  { monsterType: "monster_common_saenaegi_dokkaebi", name: "요괴", tier: "common" },
  { monsterType: "monster_common_gilireun_gumiho", name: "여우", tier: "common" },
  { monsterType: "monster_common_jangnankkureogi_jangseung", name: "허수아비", tier: "common" },
  { monsterType: "monster_common_bawi_sansillyeong", name: "바위정령", tier: "common" },
  { monsterType: "monster_common_gaeeureun_jeoseungsaja", name: "유령", tier: "common" },
];

export const BESTIARY_NAME_BY_TYPE: Record<string, string> = Object.fromEntries(
  MONSTER_BESTIARY.map((entry) => [entry.monsterType, entry.name])
);
