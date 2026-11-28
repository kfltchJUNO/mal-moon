// 사냥터(맵) 스폰 데이터 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:map
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import type { JamoTier } from "../src/types/jamo";
import type { MapDoc, MapSpawnPoint, MonsterTier } from "../src/types/map";

const MAP_ID = "beginner-field";

// 4단계: 전투 템포 개선 — 몬스터 HP를 기존 설계값 대비 30~40% 감소. 플레이해보며 조정할 땐
// 이 상수만 고치고 npm run seed:map을 다시 실행하면 된다(네임드에만 적용).
const TEMPO_HP_MULTIPLIER = 0.65;

// 12.16단계(필드 맵 확장): FieldScene의 월드는 1600x1200(FieldScene.ts의 FIELD_WORLD_WIDTH/HEIGHT와
// 반드시 같은 값 — 이 스크립트는 Node 환경이라 Phaser를 import하는 FieldScene.ts를 가져올 수 없어
// 숫자를 그대로 복제해서 쓴다).
//
// 스폰은 "구역(zone) 안 랜덤 좌표"다(MonsterSpawner.ts의 spawnZoneWidth/Height) — x,y는 구역의 중심.
// 모든 구역은 플레이어 스폰(월드 정중앙, 800,600)과 마을 복귀 포탈(1440,1080)·오래된 숲 포탈
// (1400,120) 세 지점에서 150px 이상 떨어져 있다. 네 사냥터가 같은 구역 배치를 공유하고 몬스터
// 종류만 다르다.
//
// 21단계: "맵에 비해 몬스터가 너무 적다"는 피드백으로 구역을 12개 → 24개(네임드 6 + 커먼 8 + 미니 10)로
// 늘렸다. 같은 종을 여러 구역에 번갈아 배치하는 방식이라 신규 아트는 필요 없다.
interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NAMED_ZONES: Zone[] = [
  { x: 290, y: 230, w: 280, h: 220 }, // 좌상단
  { x: 1065, y: 250, w: 230, h: 200 }, // 우상단(오래된 숲 포탈과 이격)
  { x: 290, y: 960, w: 280, h: 220 }, // 좌하단
  { x: 1130, y: 930, w: 260, h: 220 }, // 우하단(마을 복귀 포탈과 이격)
  { x: 560, y: 470, w: 220, h: 160 }, // 21단계: 중앙 좌측
  { x: 1350, y: 330, w: 200, h: 160 }, // 21단계: 우측 상단
];
const COMMON_ZONES: Zone[] = [
  { x: 190, y: 510, w: 220, h: 180 }, // 좌측 중단
  { x: 1410, y: 490, w: 220, h: 180 }, // 우측 중단
  { x: 680, y: 145, w: 260, h: 130 }, // 상단 중앙
  { x: 680, y: 1065, w: 260, h: 130 }, // 하단 중앙
  { x: 1000, y: 520, w: 180, h: 140 }, // 21단계: 중앙 우측
  { x: 470, y: 1110, w: 180, h: 110 }, // 21단계: 하단 좌측
  { x: 1530, y: 760, w: 120, h: 180 }, // 21단계: 우측 가장자리
  { x: 120, y: 760, w: 140, h: 160 }, // 21단계: 좌측 가장자리
];
const MINI_ZONES: Zone[] = [
  { x: 790, y: 310, w: 180, h: 120 },
  { x: 390, y: 675, w: 180, h: 150 },
  { x: 1240, y: 725, w: 180, h: 150 },
  { x: 840, y: 975, w: 180, h: 150 },
  { x: 560, y: 760, w: 160, h: 120 }, // 21단계부터 추가
  { x: 1050, y: 750, w: 160, h: 120 },
  { x: 930, y: 60, w: 160, h: 80 },
  { x: 1250, y: 1130, w: 160, h: 80 },
  { x: 100, y: 330, w: 140, h: 140 },
  { x: 1540, y: 250, w: 100, h: 140 },
];

type Species = Omit<MapSpawnPoint, "x" | "y" | "spawnZoneWidth" | "spawnZoneHeight" | "jamoDropTier" | "monsterTier">;

// 구역마다 종류 목록을 순서대로 번갈아 배치한다(예: 종 2개면 구역 0,2,4…는 첫째 종, 1,3,5…는 둘째 종).
function populate(zones: Zone[], species: Species[], monsterTier: MonsterTier, jamoDropTier: JamoTier): MapSpawnPoint[] {
  return zones.map((zone, i) => ({
    ...species[i % species.length],
    x: zone.x,
    y: zone.y,
    spawnZoneWidth: zone.w,
    spawnZoneHeight: zone.h,
    monsterTier,
    jamoDropTier,
  }));
}

// 미니몹(먹물 알갱이) — 클릭/접촉 즉시 처치라 maxHp/attack/baseMonsterPower는 사실상 미사용(스키마상 필수).
// monsterType이 빈 문자열이면 Monster.ts가 티어별 ink_droplet_{tier} 이미지(없으면 color 원)로 그린다.
function miniSpecies(color: number): Species {
  return { monsterType: "", baseMonsterPower: 1, color, maxHp: 1, attack: 0, level: 1, patrolRadius: 40 };
}

// 초급 사냥터 — 네임드 2종(떼쟁이달토끼/새내기도깨비), 커먼 2종(토끼/요괴). 커먼몹은 전투력비 판정
// 없이 접촉 시 항상 일필휘지전이라 baseMonsterPower는 게임플레이에 영향 없음. HP는 2~4문제로 처치되도록.
const mapDoc: MapDoc = {
  name: "초급 사냥터",
  bgmKey: "field_beginner",
  requiredLevel: 1,
  spawnPoints: [
    ...populate(
      NAMED_ZONES,
      [
        { monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 30, color: 0xff6666, maxHp: Math.round(30 * TEMPO_HP_MULTIPLIER), attack: 5, level: 1, patrolRadius: 80 },
        { monsterType: "monster_tier1_saenaegi_dokkaebi", baseMonsterPower: 60, color: 0xffaa33, maxHp: Math.round(45 * TEMPO_HP_MULTIPLIER), attack: 7, level: 2, patrolRadius: 80 },
      ],
      "named",
      "beginner"
    ),
    ...populate(
      COMMON_ZONES,
      [
        { monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 25, color: 0xff6666, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
        { monsterType: "monster_common_saenaegi_dokkaebi", name: "요괴", baseMonsterPower: 25, color: 0xffaa33, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
      ],
      "common",
      "beginner"
    ),
    ...populate(MINI_ZONES, [miniSpecies(0x4ade80)], "mini", "beginner"),
  ],
};

// 대규모 확장 2단계: absoluteBeginner 트랙 전용 기본 진입 사냥터. 신규 아트/BGM 없이 beginner
// 텍스처를 재사용(Monster.ts가 jamoDropTier==="grayscale"면 회색 틴트를 자동 적용)하고 다른
// 사냥터보다 가볍게 구성 — 구역의 앞쪽 절반 정도만 쓴다(네임드 3/커먼 4/미니 5).
const GRAYSCALE_MAP_ID = "grayscale-field";
const grayscaleMapDoc: MapDoc = {
  name: "왕초보 들판",
  bgmKey: "field_beginner",
  requiredLevel: 1,
  spawnPoints: [
    ...populate(
      NAMED_ZONES.slice(0, 3),
      [{ monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 20, color: 0xff6666, maxHp: Math.round(30 * TEMPO_HP_MULTIPLIER), attack: 4, level: 1, patrolRadius: 80 }],
      "named",
      "grayscale"
    ),
    ...populate(
      COMMON_ZONES.slice(0, 4),
      [{ monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 15, color: 0xff6666, maxHp: 25, attack: 2, level: 1, patrolRadius: 60 }],
      "common",
      "grayscale"
    ),
    ...populate(MINI_ZONES.slice(0, 5), [miniSpecies(0x9ca3af)], "mini", "grayscale"),
  ],
};

// 중급 사냥터(오래된 숲) — 12.8단계에 실제 콘텐츠로 채움. 네임드(길잃은구미호/장난꾸러기장승),
// 커먼(여우/허수아비). 스탯은 진행 곡선상 근사치(추후 플레이해보며 튜닝).
const INTERMEDIATE_MAP_ID = "intermediate-field";
const intermediateMapDoc: MapDoc = {
  name: "오래된 숲",
  bgmKey: "field_intermediate",
  requiredLevel: 5,
  spawnPoints: [
    ...populate(
      NAMED_ZONES,
      [
        { monsterType: "monster_tier2_gilireun_gumiho", baseMonsterPower: 110, color: 0xd8b4fe, maxHp: Math.round(70 * TEMPO_HP_MULTIPLIER), attack: 10, level: 6, patrolRadius: 80 },
        { monsterType: "monster_tier2_jangnankkureogi_jangseung", baseMonsterPower: 140, color: 0xa78bfa, maxHp: Math.round(85 * TEMPO_HP_MULTIPLIER), attack: 12, level: 7, patrolRadius: 80 },
      ],
      "named",
      "intermediate"
    ),
    ...populate(
      COMMON_ZONES,
      [
        { monsterType: "monster_common_gilireun_gumiho", name: "여우", baseMonsterPower: 90, color: 0xd8b4fe, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
        { monsterType: "monster_common_jangnankkureogi_jangseung", name: "허수아비", baseMonsterPower: 90, color: 0xa78bfa, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
      ],
      "common",
      "intermediate"
    ),
    ...populate(MINI_ZONES, [miniSpecies(0x60a5fa)], "mini", "intermediate"),
  ],
};

// 고급 사냥터(폐허 유적) — 중급과 동일한 배치, jamoDropTier만 advanced. requiredLevel 10은 중급(5)의
// 다음 단계이자 11단계 "레벨 10 복장 선물" 이벤트와 서사적으로 맞물리는 지점.
const ADVANCED_MAP_ID = "advanced-field";
const advancedMapDoc: MapDoc = {
  name: "폐허 유적",
  bgmKey: "field_advanced",
  requiredLevel: 10,
  spawnPoints: [
    ...populate(
      NAMED_ZONES,
      [
        { monsterType: "monster_tier3_bawi_sansillyeong", baseMonsterPower: 220, color: 0xfbbf24, maxHp: Math.round(100 * TEMPO_HP_MULTIPLIER), attack: 15, level: 10, patrolRadius: 80 },
        { monsterType: "monster_tier3_gaeeureun_jeoseungsaja", baseMonsterPower: 260, color: 0xf59e0b, maxHp: Math.round(120 * TEMPO_HP_MULTIPLIER), attack: 17, level: 11, patrolRadius: 80 },
      ],
      "named",
      "advanced"
    ),
    ...populate(
      COMMON_ZONES,
      [
        { monsterType: "monster_common_bawi_sansillyeong", name: "바위정령", baseMonsterPower: 180, color: 0xfbbf24, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
        { monsterType: "monster_common_gaeeureun_jeoseungsaja", name: "유령", baseMonsterPower: 180, color: 0xf59e0b, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
      ],
      "common",
      "advanced"
    ),
    ...populate(MINI_ZONES, [miniSpecies(0xc084fc)], "mini", "advanced"),
  ],
};

// 13단계(신규 마을 파일럿: 달빛나루) — 마을은 사냥터가 아니라 spawnPoints가 필요 없지만,
// requiredLevel 게이팅(TownScene의 checkMoonlitPortPortal)이 intermediate/advanced-field와 동일한
// "maps/{mapId}.requiredLevel을 fetch해 registry에 심어두는" 패턴을 그대로 재사용하므로 MapDoc
// 스키마를 그대로 쓴다 — spawnPoints:[]/bgmKey는 MoonlitPortTownScene이 실제로 읽지 않는다.
const MOONLIT_PORT_MAP_ID = "moonlit-port";
const moonlitPortMapDoc: MapDoc = {
  name: "달빛나루",
  bgmKey: "town_common",
  requiredLevel: 15,
  spawnPoints: [],
};

async function seed() {
  const adminDb = getAdminDb();
  const docs: [string, MapDoc][] = [
    [MAP_ID, mapDoc],
    [INTERMEDIATE_MAP_ID, intermediateMapDoc],
    [GRAYSCALE_MAP_ID, grayscaleMapDoc],
    [ADVANCED_MAP_ID, advancedMapDoc],
    [MOONLIT_PORT_MAP_ID, moonlitPortMapDoc],
  ];
  for (const [id, doc] of docs) {
    await adminDb.collection("maps").doc(id).set(doc, { merge: true });
    console.log(`[seed] 완료: maps/${id} (spawnPoints ${doc.spawnPoints.length}개, requiredLevel ${doc.requiredLevel})`);
  }
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
