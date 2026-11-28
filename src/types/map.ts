import type { JamoTier } from "./jamo";

// 6단계: 몬스터 3계층 — CLAUDE.md "몬스터 전투 방식 3계층" 참고.
// named: 기존 턴제 퀴즈(BattleScene). common: 일필휘지전(속사 인식). mini: 즉시처치+콤보.
export type MonsterTier = "named" | "common" | "mini";

// Firestore `maps/{mapId}` 문서. CLAUDE.md 스키마의 spawnPoints 최소 필드(x,y,monsterType,baseMonsterPower)에
// 도형 placeholder 렌더링/패트롤에 필요한 필드(color,maxHp,attack,level,patrolRadius)를 더했다.
export interface MapSpawnPoint {
  x: number;
  y: number;
  monsterType: string;
  baseMonsterPower: number;
  color: number;
  maxHp: number;
  attack: number;
  level: number;
  patrolRadius: number;
  jamoDropTier: JamoTier; // 4단계: 이 몬스터가 드랍하는 자모 티어 + 전투 제한시간 티어 겸용
  monsterTier: MonsterTier;
  // 커먼몹 표시 이름(예: "토끼") — 미니몹/네임드는 아직 UI에 노출하지 않아 선택 필드로 둠
  name?: string;
  // 12.16단계(필드 맵 확장): x,y를 "고정 스폰 좌표"가 아니라 "스폰 구역의 중심"으로 재해석해,
  // 이 폭/높이가 있으면 MonsterSpawner가 매 스폰(최초 스폰 포함)마다 그 사각형 안의 랜덤 좌표를
  // 고른다 — 완전 고정 좌표 반복을 피하기 위함. 둘 다 없으면(구형 데이터) 기존처럼 x,y 그대로 고정.
  spawnZoneWidth?: number;
  spawnZoneHeight?: number;
}

export type MapBgmKey = "town_common" | "field_beginner" | "field_intermediate" | "field_advanced" | "boss_trial_tower";

export interface MapDoc {
  name: string;
  spawnPoints: MapSpawnPoint[];
  bgmKey: MapBgmKey;
  requiredLevel: number; // 이 맵에 입장 가능한 최소 레벨 — 잠긴 포탈 안내에 사용
}
