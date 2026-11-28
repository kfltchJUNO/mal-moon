// 사냥터(맵) 스폰 데이터 시딩 스크립트 (Admin SDK)
// 사용법: npm run seed:map
import { config } from "dotenv";
import path from "node:path";

config({ path: path.resolve(process.cwd(), ".env.local") });

import { getAdminDb } from "../src/lib/firebaseAdmin";
import type { MapDoc, MapSpawnPoint } from "../src/types/map";

const MAP_ID = "beginner-field";

// 4단계: 전투 템포 개선 — 몬스터 HP를 기존 설계값 대비 30~40% 감소. 플레이해보며 조정할 땐
// 이 상수만 고치고 npm run seed:map을 다시 실행하면 된다.
const TEMPO_HP_MULTIPLIER = 0.65;

// 12.16단계(필드 맵 확장): 사냥터가 좁고 단조롭다는 피드백으로 FieldScene의 월드를 800x600
// 뷰포트의 2배(가로세로 각 2배 = 면적 4배, 1600x1200)로 키우고 카메라가 플레이어를 따라
// 스크롤하게 했다(FieldScene.ts의 FIELD_WORLD_WIDTH/HEIGHT와 반드시 같은 값이어야 한다 —
// 이 스크립트는 Node 환경이라 Phaser를 import하는 FieldScene.ts를 직접 가져올 수 없어 숫자를
// 그대로 복제해서 쓴다, 기존에도 800x600 좌표를 그냥 하드코딩해온 것과 같은 방식).
//
// 스폰도 "고정 좌표 하나"가 아니라 "구역(zone) 안 랜덤 좌표"로 바꿨다(MonsterSpawner.ts의
// spawnZoneWidth/Height 참고) — x,y는 이제 그 구역의 중심이다. 아래 12개 존(네임드 4 + 커먼 4 +
// 미니 4)은 플레이어 스폰(월드 정중앙, 800,600)과 마을 복귀 포탈(1440,1080)·오래된 숲 포탈
// (1400,120) 세 지점에서 전부 150px 이상 떨어지도록 배치했고, 몬스터 4종(beginner/intermediate/
// advanced 공통 — 각 맵의 몬스터 이미지만 다를 뿐 좌표 배치는 동일 지형이라 그대로 재사용) 전부
// 이 동일한 구역 배치를 쓴다. 몬스터 스폰 "개수"는 기존 대비 2배로 늘렸다(맵 면적은 4배 커졌지만,
// 순수 면적 비례(4배)로 늘리면 과밀/성능 부담이 커질 수 있어 가로세로 확장 비율(2배)에 맞춘
// 절충 — 플레이해보며 추가 조정 여지 있음, CLAUDE.md 참고). 새로 생긴 자리는 같은 몬스터
// 종을 다른 구역에 하나 더 배치하는 방식(신규 아트 제작 없이 스폰 수만 늘림).
interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NAMED_ZONES: Zone[] = [
  { x: 290, y: 230, w: 280, h: 220 }, // N1: 좌상단
  { x: 1065, y: 250, w: 230, h: 200 }, // N2: 우상단(오래된 숲 포탈과 이격)
  { x: 290, y: 960, w: 280, h: 220 }, // N3: 좌하단
  { x: 1130, y: 930, w: 260, h: 220 }, // N4: 우하단(마을 복귀 포탈과 이격)
];
const COMMON_ZONES: Zone[] = [
  { x: 190, y: 510, w: 220, h: 180 }, // C1: 좌측 중단
  { x: 1410, y: 490, w: 220, h: 180 }, // C2: 우측 중단
  { x: 680, y: 145, w: 260, h: 130 }, // C3: 상단 중앙
  { x: 680, y: 1065, w: 260, h: 130 }, // C4: 하단 중앙
];
const MINI_ZONES: Zone[] = [
  { x: 790, y: 310, w: 180, h: 120 }, // M1
  { x: 390, y: 675, w: 180, h: 150 }, // M2
  { x: 1240, y: 725, w: 180, h: 150 }, // M3
  { x: 840, y: 975, w: 180, h: 150 }, // M4
];

function zonePoint(zone: Zone): Pick<MapSpawnPoint, "x" | "y" | "spawnZoneWidth" | "spawnZoneHeight"> {
  return { x: zone.x, y: zone.y, spawnZoneWidth: zone.w, spawnZoneHeight: zone.h };
}

// 기존 MonsterSpawner.ts에 하드코딩돼 있던 스폰 좌표를 그대로 옮기고 baseMonsterPower를 추가.
// 신규 유저 기본 combatPower(~50) 기준 monster-0은 통과 가능, monster-1은 확률 조우가 나오도록 설정.
// monsterType은 public/assets/monsters/{monsterType}.png 파일명과 그대로 매칭된다(ingest_monster_assets.py 산출물).
// 초급 사냥터라 tier1(초급) 몬스터 2종을 각각 서로 다른 구역 2곳에 배치(2종 × 2구역 = 4존).
// designMaxHp는 TEMPO_HP_MULTIPLIER 적용 전 기준값(문서화용).
const namedSpawnDesigns: (Omit<MapSpawnPoint, "maxHp" | "jamoDropTier" | "monsterTier"> & { designMaxHp: number })[] = [
  { ...zonePoint(NAMED_ZONES[0]), monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 30, color: 0xff6666, designMaxHp: 30, attack: 5, level: 1, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[2]), monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 30, color: 0xff6666, designMaxHp: 30, attack: 5, level: 1, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[1]), monsterType: "monster_tier1_saenaegi_dokkaebi", baseMonsterPower: 60, color: 0xffaa33, designMaxHp: 45, attack: 7, level: 2, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[3]), monsterType: "monster_tier1_saenaegi_dokkaebi", baseMonsterPower: 60, color: 0xffaa33, designMaxHp: 45, attack: 7, level: 2, patrolRadius: 80 },
];

// 8단계: 커먼몹 전용 아트(monster_common_*.png, scripts/ingestMonsterVariantAssets.ts) 반영 —
// 6단계엔 네임드 이미지를 축소 재활용했으나 이제 실제 커먼몹 이미지를 쓴다(Monster.ts는 스케일만
// 줄이고 글로우는 계속 뺀다). 전투력비 판정 없이 접촉 시 항상 일필휘지전(퀵배틀)으로 진입하므로
// baseMonsterPower는 게임플레이에 영향 없음(스키마상 필수 필드라 채워만 둠). HP는 2~4문제로 처치되도록 낮게.
// 10.7단계: 커먼몹 6종 중 이 사냥터(초급)에 배치 가능한 건 2종뿐 — 나머지 4종(여우/허수아비/유령/
// 바위정령)은 자모 티어가 중급/고급이라 여기 못 둔다(data/raw-assets/monsters/ 원본 파일명의
// "N_티어_이름" 접두어로 확인됨). 나머지 4종은 아래 intermediate/advanced 배치에서 사용.
const commonSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = [
  { ...zonePoint(COMMON_ZONES[0]), monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 25, color: 0xff6666, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[2]), monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 25, color: 0xff6666, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[1]), monsterType: "monster_common_saenaegi_dokkaebi", name: "요괴", baseMonsterPower: 25, color: 0xffaa33, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[3]), monsterType: "monster_common_saenaegi_dokkaebi", name: "요괴", baseMonsterPower: 25, color: 0xffaa33, maxHp: 30, attack: 3, level: 1, patrolRadius: 60 },
];

// 6단계: 미니몹(먹물 알갱이) — 이미지 없이 Monster.ts가 자모 티어 색상 원으로 렌더링(monsterType 불필요).
// 클릭/접촉 즉시 처치라 maxHp/attack/baseMonsterPower는 사실상 미사용(스키마상 채워만 둠).
const miniSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = MINI_ZONES.map((zone) => ({
  ...zonePoint(zone),
  monsterType: "",
  baseMonsterPower: 1,
  color: 0x4ade80,
  maxHp: 1,
  attack: 0,
  level: 1,
  patrolRadius: 40,
}));

const mapDoc: MapDoc = {
  name: "초급 사냥터",
  bgmKey: "field_beginner",
  requiredLevel: 1,
  spawnPoints: [
    ...namedSpawnDesigns.map(({ designMaxHp, ...rest }): MapSpawnPoint => ({
      ...rest,
      maxHp: Math.round(designMaxHp * TEMPO_HP_MULTIPLIER),
      jamoDropTier: "beginner",
      monsterTier: "named",
    })),
    ...commonSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "beginner", monsterTier: "common" })),
    ...miniSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "beginner", monsterTier: "mini" })),
  ],
};

// 대규모 확장 2단계: absoluteBeginner 트랙 전용 기본 진입 사냥터. 신규 아트/BGM 없이 beginner
// 텍스처를 재사용(Monster.ts가 jamoDropTier==="grayscale"면 회색 틴트를 자동 적용)하고, 기존
// beginner-field보다 가볍게 구성 — 12.16단계로 종당 1곳→2곳(named/common/mini 각 2개, 첫 두 존만
// 사용)으로 늘렸다. requiredLevel 1 그대로.
const GRAYSCALE_MAP_ID = "grayscale-field";
const grayscaleMapDoc: MapDoc = {
  name: "왕초보 들판",
  bgmKey: "field_beginner",
  requiredLevel: 1,
  spawnPoints: [
    { ...zonePoint(NAMED_ZONES[0]), monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 20, color: 0xff6666, maxHp: Math.round(30 * TEMPO_HP_MULTIPLIER), attack: 4, level: 1, patrolRadius: 80, jamoDropTier: "grayscale", monsterTier: "named" },
    { ...zonePoint(NAMED_ZONES[1]), monsterType: "monster_tier1_ttejaengi_daltokki", baseMonsterPower: 20, color: 0xff6666, maxHp: Math.round(30 * TEMPO_HP_MULTIPLIER), attack: 4, level: 1, patrolRadius: 80, jamoDropTier: "grayscale", monsterTier: "named" },
    { ...zonePoint(COMMON_ZONES[0]), monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 15, color: 0xff6666, maxHp: 25, attack: 2, level: 1, patrolRadius: 60, jamoDropTier: "grayscale", monsterTier: "common" },
    { ...zonePoint(COMMON_ZONES[1]), monsterType: "monster_common_ttejaengi_daltokki", name: "토끼", baseMonsterPower: 15, color: 0xff6666, maxHp: 25, attack: 2, level: 1, patrolRadius: 60, jamoDropTier: "grayscale", monsterTier: "common" },
    { ...zonePoint(MINI_ZONES[0]), monsterType: "", baseMonsterPower: 1, color: 0x9ca3af, maxHp: 1, attack: 0, level: 1, patrolRadius: 40, jamoDropTier: "grayscale", monsterTier: "mini" },
    { ...zonePoint(MINI_ZONES[1]), monsterType: "", baseMonsterPower: 1, color: 0x9ca3af, maxHp: 1, attack: 0, level: 1, patrolRadius: 40, jamoDropTier: "grayscale", monsterTier: "mini" },
  ],
};

// 중급 사냥터(오래된 숲) — 7단계엔 잠긴 포탈 안내용으로 requiredLevel만 채운 빈 placeholder였으나,
// 12.8단계에 실제 콘텐츠로 채웠다. 10단계에 이미 인제스트된 네임드/커먼몹(길잃은구미호/
// 장난꾸러기장승, 여우/허수아비)을 beginner-field와 동일한 12구역 배치(12.16단계)로 배치.
// 스탯은 정밀 밸런싱이 아니라 진행 곡선상 합리적인 근사치(추후 플레이해보며 튜닝 여지 남김,
// TEMPO_HP_MULTIPLIER는 named에만 적용해 beginner와 동일한 스케일 기준 유지).
const INTERMEDIATE_MAP_ID = "intermediate-field";
const intermediateNamedSpawnDesigns: (Omit<MapSpawnPoint, "maxHp" | "jamoDropTier" | "monsterTier"> & { designMaxHp: number })[] = [
  { ...zonePoint(NAMED_ZONES[0]), monsterType: "monster_tier2_gilireun_gumiho", baseMonsterPower: 110, color: 0xd8b4fe, designMaxHp: 70, attack: 10, level: 6, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[2]), monsterType: "monster_tier2_gilireun_gumiho", baseMonsterPower: 110, color: 0xd8b4fe, designMaxHp: 70, attack: 10, level: 6, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[1]), monsterType: "monster_tier2_jangnankkureogi_jangseung", baseMonsterPower: 140, color: 0xa78bfa, designMaxHp: 85, attack: 12, level: 7, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[3]), monsterType: "monster_tier2_jangnankkureogi_jangseung", baseMonsterPower: 140, color: 0xa78bfa, designMaxHp: 85, attack: 12, level: 7, patrolRadius: 80 },
];
const intermediateCommonSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = [
  { ...zonePoint(COMMON_ZONES[0]), monsterType: "monster_common_gilireun_gumiho", name: "여우", baseMonsterPower: 90, color: 0xd8b4fe, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[2]), monsterType: "monster_common_gilireun_gumiho", name: "여우", baseMonsterPower: 90, color: 0xd8b4fe, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[1]), monsterType: "monster_common_jangnankkureogi_jangseung", name: "허수아비", baseMonsterPower: 90, color: 0xa78bfa, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[3]), monsterType: "monster_common_jangnankkureogi_jangseung", name: "허수아비", baseMonsterPower: 90, color: 0xa78bfa, maxHp: 45, attack: 6, level: 6, patrolRadius: 60 },
];
const intermediateMiniSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = MINI_ZONES.map((zone) => ({
  ...zonePoint(zone),
  monsterType: "",
  baseMonsterPower: 1,
  color: 0x60a5fa,
  maxHp: 1,
  attack: 0,
  level: 1,
  patrolRadius: 40,
}));
const intermediateMapDoc: MapDoc = {
  name: "오래된 숲",
  bgmKey: "field_intermediate",
  requiredLevel: 5,
  spawnPoints: [
    ...intermediateNamedSpawnDesigns.map(({ designMaxHp, ...rest }): MapSpawnPoint => ({
      ...rest,
      maxHp: Math.round(designMaxHp * TEMPO_HP_MULTIPLIER),
      jamoDropTier: "intermediate",
      monsterTier: "named",
    })),
    ...intermediateCommonSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "intermediate", monsterTier: "common" })),
    ...intermediateMiniSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "intermediate", monsterTier: "mini" })),
  ],
};

// 고급 사냥터(폐허 유적) — 중급과 동일한 배치 패턴(12.16단계로 12구역), jamoDropTier만 advanced로.
// requiredLevel 10은 중급(5)의 다음 단계이자 11단계 "레벨 10 복장 선물" 이벤트와 서사적으로
// 맞물리는 지점으로 결정.
const ADVANCED_MAP_ID = "advanced-field";
const advancedNamedSpawnDesigns: (Omit<MapSpawnPoint, "maxHp" | "jamoDropTier" | "monsterTier"> & { designMaxHp: number })[] = [
  { ...zonePoint(NAMED_ZONES[0]), monsterType: "monster_tier3_bawi_sansillyeong", baseMonsterPower: 220, color: 0xfbbf24, designMaxHp: 100, attack: 15, level: 10, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[2]), monsterType: "monster_tier3_bawi_sansillyeong", baseMonsterPower: 220, color: 0xfbbf24, designMaxHp: 100, attack: 15, level: 10, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[1]), monsterType: "monster_tier3_gaeeureun_jeoseungsaja", baseMonsterPower: 260, color: 0xf59e0b, designMaxHp: 120, attack: 17, level: 11, patrolRadius: 80 },
  { ...zonePoint(NAMED_ZONES[3]), monsterType: "monster_tier3_gaeeureun_jeoseungsaja", baseMonsterPower: 260, color: 0xf59e0b, designMaxHp: 120, attack: 17, level: 11, patrolRadius: 80 },
];
const advancedCommonSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = [
  { ...zonePoint(COMMON_ZONES[0]), monsterType: "monster_common_bawi_sansillyeong", name: "바위정령", baseMonsterPower: 180, color: 0xfbbf24, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[2]), monsterType: "monster_common_bawi_sansillyeong", name: "바위정령", baseMonsterPower: 180, color: 0xfbbf24, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[1]), monsterType: "monster_common_gaeeureun_jeoseungsaja", name: "유령", baseMonsterPower: 180, color: 0xf59e0b, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
  { ...zonePoint(COMMON_ZONES[3]), monsterType: "monster_common_gaeeureun_jeoseungsaja", name: "유령", baseMonsterPower: 180, color: 0xf59e0b, maxHp: 60, attack: 9, level: 10, patrolRadius: 60 },
];
const advancedMiniSpawnDesigns: Omit<MapSpawnPoint, "jamoDropTier" | "monsterTier">[] = MINI_ZONES.map((zone) => ({
  ...zonePoint(zone),
  monsterType: "",
  baseMonsterPower: 1,
  color: 0xc084fc,
  maxHp: 1,
  attack: 0,
  level: 1,
  patrolRadius: 40,
}));
const advancedMapDoc: MapDoc = {
  name: "폐허 유적",
  bgmKey: "field_advanced",
  requiredLevel: 10,
  spawnPoints: [
    ...advancedNamedSpawnDesigns.map(({ designMaxHp, ...rest }): MapSpawnPoint => ({
      ...rest,
      maxHp: Math.round(designMaxHp * TEMPO_HP_MULTIPLIER),
      jamoDropTier: "advanced",
      monsterTier: "named",
    })),
    ...advancedCommonSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "advanced", monsterTier: "common" })),
    ...advancedMiniSpawnDesigns.map((rest): MapSpawnPoint => ({ ...rest, jamoDropTier: "advanced", monsterTier: "mini" })),
  ],
};

// 13단계(신규 마을 파일럿: 달빛나루) — 마을은 사냥터가 아니라 spawnPoints가 필요 없지만,
// requiredLevel 게이팅(TownScene의 checkMoonlitPortPortal)이 intermediate/advanced-field와 동일한
// "maps/{mapId}.requiredLevel을 fetch해 registry에 심어두는" 패턴을 그대로 재사용하므로 MapDoc
// 스키마를 그대로 쓴다 — spawnPoints:[]/bgmKey는 MoonlitPortTownScene이 실제로 읽지 않는다
// (씬이 자체적으로 town_common을 하드코딩 재생, 첫마을과 동일한 방식). requiredLevel=15는
// 12.11단계로 반영된 Lv10~14 복장 구간 다음 단계로 자연스럽게 이어지는 지점.
const MOONLIT_PORT_MAP_ID = "moonlit-port";
const moonlitPortMapDoc: MapDoc = {
  name: "달빛나루",
  bgmKey: "town_common",
  requiredLevel: 15,
  spawnPoints: [],
};

async function seed() {
  const adminDb = getAdminDb();
  await adminDb.collection("maps").doc(MAP_ID).set(mapDoc, { merge: true });
  console.log(`[seed] 완료: maps/${MAP_ID} 문서 업로드 (spawnPoints ${mapDoc.spawnPoints.length}개)`);
  await adminDb.collection("maps").doc(INTERMEDIATE_MAP_ID).set(intermediateMapDoc, { merge: true });
  console.log(`[seed] 완료: maps/${INTERMEDIATE_MAP_ID} 문서 업로드 (spawnPoints ${intermediateMapDoc.spawnPoints.length}개)`);
  await adminDb.collection("maps").doc(GRAYSCALE_MAP_ID).set(grayscaleMapDoc, { merge: true });
  console.log(`[seed] 완료: maps/${GRAYSCALE_MAP_ID} 문서 업로드 (spawnPoints ${grayscaleMapDoc.spawnPoints.length}개)`);
  await adminDb.collection("maps").doc(ADVANCED_MAP_ID).set(advancedMapDoc, { merge: true });
  console.log(`[seed] 완료: maps/${ADVANCED_MAP_ID} 문서 업로드 (spawnPoints ${advancedMapDoc.spawnPoints.length}개)`);
  await adminDb.collection("maps").doc(MOONLIT_PORT_MAP_ID).set(moonlitPortMapDoc, { merge: true });
  console.log(`[seed] 완료: maps/${MOONLIT_PORT_MAP_ID} 문서 업로드 (requiredLevel ${moonlitPortMapDoc.requiredLevel})`);
}

seed().catch((err) => {
  console.error("[seed] 실패:", err);
  process.exit(1);
});
