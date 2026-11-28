import Phaser from "phaser";
import {
  Player,
  preloadPlayerTextures,
  readCharacterAppearanceFromRegistry,
  readOutfitTierFromRegistry,
} from "../entities/Player";
import type { Monster } from "../entities/Monster";
import { MonsterSpawner } from "../managers/MonsterSpawner";
import { fillCameraBackdrop, setupWorldCamera, applyCrispFilter } from "../camera";
import { cameraView, ensureHudRunning, type HudSnapshot, type HudSource, type MinimapMarker } from "../hud";
import { resolveEncounter } from "@/lib/combat";
import { playBgm } from "@/lib/bgm";
import { postWithAuth } from "@/lib/apiClient";
import { playSfx } from "@/lib/sfx";
import { spawnIndexFromMonsterId } from "@/lib/spawnRules";
import type { MapBgmKey, MapSpawnPoint } from "@/types/map";
import { createTextStyle } from "../textStyle";

// 7단계: 초급 사냥터(마을 근교 들판) 배경 — 처음엔 원본 이미지를 통째로 늘려 썼다가(타일 그리드가
// 그대로 드러나는 문제) TownScene과 동일하게 실제 Tilemap API 기반으로 교체.
// 초급사냥터-마을근교들판.png도 첫마을.png와 같은 128px 그리드 타일셋 시트임을 sharp로 확인,
// 잔디/키큰풀/꽃밭 3종만 32px로 잘라 만든 미니 타일셋(public/assets/tilesets/field/field_tiles.png) 사용.
const TILE_SIZE = 32;

// 12.16단계(필드 맵 확장): 사냥터가 좁고 단조롭다는 피드백 — 게임 캔버스(뷰포트, GAME_WIDTH x
// GAME_HEIGHT=800x600)는 그대로 두고, 필드 "월드"만 그보다 2배 크게(가로세로 각 2배 = 면적 4배)
// 키운 뒤 카메라가 플레이어를 따라 스크롤하게 한다 — TownScene/BattleScene은 여전히 월드=뷰포트라
// 이 상수들은 FieldScene 전용으로 분리(GAME_WIDTH/HEIGHT를 직접 바꾸면 다른 씬의 하드코딩된
// UI/포탈 좌표가 전부 깨진다, config.ts의 FIT 스케일링 설명 참고).
export const FIELD_WORLD_WIDTH = 1600;
export const FIELD_WORLD_HEIGHT = 1200;
const MAP_COLS = FIELD_WORLD_WIDTH / TILE_SIZE; // 50
const MAP_ROWS = Math.ceil(FIELD_WORLD_HEIGHT / TILE_SIZE); // 38

// 12.12단계: 중급/고급 사냥터 정식 타일셋+원경 — currentMapId별로 어떤 미니 타일셋(3x1, field_tiles.png와
// 동일 구조)과 원경 이미지를 쓸지 결정한다. beginner-field/grayscale-field는 기존 field_tiles.png를
// 그대로 재사용(회귀 없음, 원경 없음 — 원래도 없었음). intermediate/advanced만 정식 자산으로 교체.
// 원경은 패럴랙스 스크롤 없이 고정 배경으로 적용(프로젝트에 기존 패럴랙스 패턴이 없어 이번엔
// 고정 배경으로 우선 구현 — 패럴랙스는 다음 단계로 남김, CLAUDE.md 참고).
interface FieldTilesetSpec {
  tilesetKey: string;
  tilesetFile: string;
  backgroundKey?: string;
  backgroundFile?: string;
}

const FIELD_TILESET_SPECS: Record<string, FieldTilesetSpec> = {
  "beginner-field": { tilesetKey: "field_tiles", tilesetFile: "field_tiles.png" },
  "grayscale-field": { tilesetKey: "field_tiles", tilesetFile: "field_tiles.png" },
  "intermediate-field": {
    tilesetKey: "intermediate_tiles",
    tilesetFile: "intermediate_tiles.png",
    backgroundKey: "intermediate_background",
    backgroundFile: "intermediate_background.png",
  },
  "advanced-field": {
    tilesetKey: "advanced_tiles",
    tilesetFile: "advanced_tiles.png",
    backgroundKey: "advanced_background",
    backgroundFile: "advanced_background.png",
  },
};

function resolveFieldTilesetSpec(currentMapId: string): FieldTilesetSpec {
  return FIELD_TILESET_SPECS[currentMapId] ?? FIELD_TILESET_SPECS["beginner-field"];
}

// 타일 인덱스 — 어떤 필드든 미니 타일셋은 항상 3x1 그리드(기본/변형1/변형2)라 이 인덱스가
// 그대로 재사용된다(intermediate_tiles.png/advanced_tiles.png도 동일 구조로 인제스트됨,
// 12.12단계 참고) — 이름은 초급 들판 기준이지만 실제로는 "기본/변형1/변형2" 의미로 쓰인다.
const TILE_GRASS = 0;
const TILE_TALL_GRASS = 1;
const TILE_FLOWER = 2;

// 들판이라 마을처럼 길/울타리 없이 지형 전체에 변형 타일 2종을 결정적(고정) 패턴으로 흩뿌려
// 단조로운 단색 배경이 되지 않게 한다 — 몬스터/플레이어는 depth로 항상 위에 그려지므로
// 어떤 타일이 깔려도 시각적으로 문제없다.
//
// 12.16단계: 월드가 4배 커지면서 예전의 "칸마다 % 19/23 노이즈"만으로는 화면 전체에 같은
// 밀도의 점무늬가 균일하게 반복돼(격자 반복 느낌) 오히려 더 단조로워 보였다 — 12타일(384px)
// 단위의 "매크로 구역"으로 나눠 구역별로 sparse(거의 맨 잔디)/normal(기존과 동일)/dense(장식
// 타일 촘촘)를 결정적 해시로 배정하고, 그 구역 안에서만 노이즈 임계값을 다르게 적용한다 —
// 여전히 완전 랜덤이 아니라 고정 패턴이라 재현 가능하지만, 빈 공간과 밀집 구역이 실제로 섞여
// 보인다.
const REGION_TILE_SIZE = 12;
type Density = "sparse" | "normal" | "dense";

function regionDensity(regionRow: number, regionCol: number): Density {
  const hash = (regionRow * 7 + regionCol * 13) % 5;
  if (hash < 2) return "sparse"; // 5칸 중 2칸(40%)
  if (hash < 4) return "normal"; // 5칸 중 2칸(40%)
  return "dense"; // 5칸 중 1칸(20%) — 너무 자주 나오면 오히려 빽빽함이 단조로워짐
}

const DENSITY_THRESHOLDS: Record<Density, { flower: number; tallGrass: number }> = {
  sparse: { flower: 1, tallGrass: 1 },
  normal: { flower: 2, tallGrass: 3 },
  dense: { flower: 4, tallGrass: 6 },
};

function buildFieldMapData(): number[][] {
  const grid: number[][] = [];
  for (let row = 0; row < MAP_ROWS; row++) {
    const rowData: number[] = [];
    for (let col = 0; col < MAP_COLS; col++) {
      const density = regionDensity(Math.floor(row / REGION_TILE_SIZE), Math.floor(col / REGION_TILE_SIZE));
      const threshold = DENSITY_THRESHOLDS[density];
      const flowerNoise = (row * 5 + col * 11) % 19;
      const tallGrassNoise = (row * 7 + col * 13) % 23;
      let tile = TILE_GRASS;
      if (flowerNoise < threshold.flower) tile = TILE_FLOWER;
      else if (tallGrassNoise < threshold.tallGrass) tile = TILE_TALL_GRASS;
      rowData.push(tile);
    }
    grid.push(rowData);
  }
  return grid;
}

interface BattleEndedPayload {
  // "cancelled": 서버가 전투 시작을 거부한 경우(BattleScene.beginBattle) — 승패 처리 없이 재개만.
  outcome: "win" | "lose" | "cancelled";
  monsterId: string;
}

interface MiniMonsterKillResult {
  dropAmount: number;
  isJackpot: boolean;
  tier: string;
}

// 사냥터 진입 시(TownScene 포탈 경유) 및 패배 시 복귀 지점 — 확장된 월드의 정중앙.
const PLAYER_SPAWN_X = FIELD_WORLD_WIDTH / 2;
const PLAYER_SPAWN_Y = FIELD_WORLD_HEIGHT / 2;

// Y-정렬: 배경(depth 0 기본값)보다 항상 위에 오도록 동적 오브젝트(플레이어/몬스터)의
// depth 기준선을 띄워둔다. 최종 depth는 매 프레임 base + sprite.y로 갱신된다.
const DYNAMIC_DEPTH_BASE = 10;

// 강제 조우 사거리(px) — 이 범위 안에 들어오면 F로 전투력비 무시하고 바로 전투 진입 가능(네임드 전용)
const FORCE_ENGAGE_RANGE_PX = 60;

// 미니몹 콤보 — 서버(/api/miniMonster/kill)의 실제 판정 윈도우와 동일한 값을 로컬 표시용으로도 사용.
// 이 타이머는 순수 UX 표시용이라 서버 판정과 약간 어긋나도 무해하다(보상 계산은 항상 서버가 함).
const MINI_COMBO_WINDOW_MS = 2000;

// 화면 밖 몬스터 순찰 정지(렉 개선) — 카메라 범위에서 이 거리 이상 떨어지면 멈춘다. 순찰 반경(최대 80)보다
// 넉넉해서, 멈춰 있던 몬스터가 화면에 들어오기 전에 다시 움직이기 시작한다.
const PATROL_ACTIVE_MARGIN_PX = 160;
const PATROL_CHECK_INTERVAL_MS = 250;
const MINI_COMBO_NEAR_MISS_MS = 500;

// 마을 복귀 포탈 — 몬스터 스폰 구역(아래 seedMap.ts의 12개 존)과 안 겹치는 우하단 모서리.
// 12.16단계: 월드가 2배(가로세로)로 커진 만큼 기존 800x600 기준 좌표(720,540)를 그대로 2배해서
// 상대적 위치(우하단 모서리 느낌)를 유지했다.
const TOWN_PORTAL_X = 1440;
const TOWN_PORTAL_Y = 1080;
const TOWN_PORTAL_WIDTH = 140;
const TOWN_PORTAL_HEIGHT = 60;

// "오래된 숲(중급 사냥터)" 포탈 — maps/intermediate-field의 requiredLevel과 현재 레벨을 비교해서
// 미달이면 "아직 갈 수 없습니다" 안내만, 충족하면 접촉 시 실제로 전환된다(이번 세션에 실 콘텐츠로
// 승격 — 7단계엔 안내 문구만 바뀌는 placeholder였음). currentMapId가 beginner-field/grayscale-field일
// 때만 그려진다(이미 중급/고급 필드 안에서는 "자기 자신으로" 다시 가는 포탈을 보여주지 않기 위함).
// 12.16단계: 기존 800x600 기준 좌표(700,60)를 2배해 우상단 모서리 위치를 유지.
const INTERMEDIATE_PORTAL_X = 1400;
const INTERMEDIATE_PORTAL_Y = 120;
const INTERMEDIATE_PORTAL_WIDTH = 140;
const INTERMEDIATE_PORTAL_HEIGHT = 50;
const INTERMEDIATE_PORTAL_RANGE_PX = 90;

// 미니맵 제목/바닥색 — 맵마다 분위기에 맞춘 색(정확한 지형이 아니라 구분용).
const FIELD_MINIMAP_STYLES: Record<string, { title: string; groundColor: number }> = {
  "beginner-field": { title: "마을 근교 들판", groundColor: 0x3f7a35 },
  "grayscale-field": { title: "왕초보 들판", groundColor: 0x5f6b5a },
  "intermediate-field": { title: "오래된 숲", groundColor: 0x2c4a28 },
  "advanced-field": { title: "폐허 유적", groundColor: 0x55524a },
};

export class FieldScene extends Phaser.Scene implements HudSource {
  private player!: Player;
  private spawner!: MonsterSpawner;
  private forceEngageHint!: Phaser.GameObjects.Text;
  private miniComboCount = 0;
  private miniComboExpiresAt = 0;
  // 킬 연출(트윈) 진행 중인 미니몹이 중복 처치되지 않도록(클릭+접촉이 겹치는 경우 등)
  private killingMonsterIds = new Set<string>();
  // 접촉 중 몬스터별로 조우 판정을 한 번만 굴리기 위한 상태(계속 겹쳐 있어도 매 프레임 재추첨하지 않음)
  private contactedMonsterIds = new Set<string>();
  private nextPatrolCheckAt = 0;
  private townPortalZone!: Phaser.GameObjects.Rectangle;
  // beginner-field/grayscale-field에서만 생성된다(currentMapId 조건부) — 중급/고급 필드 안에서는 null.
  private intermediatePortalZone: Phaser.GameObjects.Rectangle | null = null;
  private intermediatePortalHint: Phaser.GameObjects.Text | null = null;

  constructor() {
    super("FieldScene");
  }

  // PhaserGame.tsx가 registry.set('mapSpawnPoints', ...)을 new Phaser.Game() 직후 동기 호출하므로
  // 씬 부트(preload)가 도는 시점엔 이미 값이 채워져 있다 — 씬 재시작 없이(pause/resume만 함) 한 번만 로드된다.
  // 텍스처 매니저는 씬이 아니라 게임 인스턴스 전역이라, 여기서 로드해두면 이후 BattleScene에서도
  // 다시 로드할 필요 없이 그대로 쓸 수 있다.
  preload() {
    const spawnPoints = (this.registry.get("mapSpawnPoints") as MapSpawnPoint[]) ?? [];
    // 미니몹은 monsterType이 빈 문자열(전용 텍스처는 jamoDropTier 기준 ink_droplet_* 로 별도 로드) — 로드 대상에서 제외
    const monsterTypes = new Set(spawnPoints.map((p) => p.monsterType).filter((type) => type.length > 0));
    monsterTypes.forEach((type) => {
      if (!this.textures.exists(type)) {
        this.load.image(type, `/assets/monsters/${type}.png`);
      }
    });

    // 미니몹(먹물 알갱이) 전용 이미지 — 실제 배치된 티어만 로드(8단계, Monster.ts 참고)
    const miniTiers = new Set(spawnPoints.filter((p) => p.monsterTier === "mini").map((p) => p.jamoDropTier));
    miniTiers.forEach((tier) => {
      const key = `ink_droplet_${tier}`;
      if (!this.textures.exists(key)) {
        this.load.image(key, `/assets/monsters/${key}.png`);
      }
    });

    const appearance = readCharacterAppearanceFromRegistry(this);
    preloadPlayerTextures(this, appearance.gender, appearance.hairStyle, appearance.eyeShape);

    const currentMapId = (this.registry.get("currentMapId") as string | undefined) ?? "beginner-field";
    const tilesetSpec = resolveFieldTilesetSpec(currentMapId);
    if (!this.textures.exists(tilesetSpec.tilesetKey)) {
      this.load.image(tilesetSpec.tilesetKey, `/assets/tilesets/field/${tilesetSpec.tilesetFile}`);
    }
    if (tilesetSpec.backgroundKey && tilesetSpec.backgroundFile && !this.textures.exists(tilesetSpec.backgroundKey)) {
      this.load.image(tilesetSpec.backgroundKey, `/assets/tilesets/field/${tilesetSpec.backgroundFile}`);
    }
  }

  create() {
    const currentMapId = (this.registry.get("currentMapId") as string | undefined) ?? "beginner-field";
    const tilesetSpec = resolveFieldTilesetSpec(currentMapId);

    applyCrispFilter(this, tilesetSpec.tilesetKey);
    const map = this.make.tilemap({ data: buildFieldMapData(), tileWidth: TILE_SIZE, tileHeight: TILE_SIZE });
    const tileset = map.addTilesetImage(tilesetSpec.tilesetKey, tilesetSpec.tilesetKey, TILE_SIZE, TILE_SIZE, 0, 0);
    if (tileset) map.createLayer(0, tileset, 0, 0);

    this.physics.world.setBounds(0, 0, FIELD_WORLD_WIDTH, FIELD_WORLD_HEIGHT);

    const appearance = readCharacterAppearanceFromRegistry(this);
    this.player = new Player(this, PLAYER_SPAWN_X, PLAYER_SPAWN_Y, appearance, readOutfitTierFromRegistry(this));

    // 12.16단계: 카메라가 월드 경계 안에서 플레이어를 따라 스크롤(21단계부터 확대 포함, camera.ts).
    setupWorldCamera(this, this.player.sprite, FIELD_WORLD_WIDTH, FIELD_WORLD_HEIGHT);
    ensureHudRunning(this);

    // 원경(패럴랙스 없이 고정 배경, 12.12단계) — 카메라에 고정해 항상 화면 전체를 채운다.
    // 타일 레이어(depth 0)보다 뒤(depth -1). beginner-field/grayscale-field는 backgroundKey가 없다.
    if (tilesetSpec.backgroundKey && this.textures.exists(tilesetSpec.backgroundKey)) {
      fillCameraBackdrop(this, this.add.image(0, 0, tilesetSpec.backgroundKey).setDepth(-1));
    }

    const spawnPoints = (this.registry.get("mapSpawnPoints") as MapSpawnPoint[]) ?? [];
    this.spawner = new MonsterSpawner(this, spawnPoints);

    const bgmKey = (this.registry.get("mapBgmKey") as MapBgmKey) ?? "field_beginner";
    playBgm(bgmKey);

    // 화면 고정 안내 문구와 미니몹 콤보 표시는 HudScene이 그린다(getHudSnapshot 참고).

    // 사거리 안에 몬스터가 들어왔을 때만 보이는 강제 조우 안내 — 몬스터 머리 위로 매 프레임 위치 갱신
    this.forceEngageHint = this.add
      .text(0, 0, "F: 강제로 싸움 걸기", createTextStyle({ fontSize: "12px", color: "#ffe066" }))
      .setOrigin(0.5, 1)
      .setDepth(1000)
      .setVisible(false);

    // 마을 복귀 포탈(7단계 왕복 이동) — TownScene 포탈과 동일한 접촉 판정 방식
    this.townPortalZone = this.add
      .rectangle(TOWN_PORTAL_X, TOWN_PORTAL_Y, TOWN_PORTAL_WIDTH, TOWN_PORTAL_HEIGHT, 0x60a5fa, 0.25)
      .setStrokeStyle(2, 0x60a5fa, 0.8)
      .setDepth(1);
    this.add
      .text(
        TOWN_PORTAL_X,
        TOWN_PORTAL_Y - TOWN_PORTAL_HEIGHT / 2 - 12,
        "마을로 돌아가기",
        createTextStyle({ fontSize: "12px", color: "#ffe066" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);

    // "오래된 숲(중급)" 포탈 — 이미 중급/고급 필드 안에 있을 때는 "자기 자신으로" 다시 가는
    // 포탈을 보여주지 않도록 currentMapId가 기본 필드(beginner-field/grayscale-field)일 때만 생성.
    if (currentMapId === "beginner-field" || currentMapId === "grayscale-field") {
      this.intermediatePortalZone = this.add
        .rectangle(INTERMEDIATE_PORTAL_X, INTERMEDIATE_PORTAL_Y, INTERMEDIATE_PORTAL_WIDTH, INTERMEDIATE_PORTAL_HEIGHT, 0x666666, 0.25)
        .setStrokeStyle(2, 0x999999, 0.8)
        .setDepth(1);
      this.add
        .text(
          INTERMEDIATE_PORTAL_X,
          INTERMEDIATE_PORTAL_Y - INTERMEDIATE_PORTAL_HEIGHT / 2 - 10,
          "오래된 숲",
          createTextStyle({ fontSize: "12px", color: "#999999" })
        )
        .setOrigin(0.5, 1)
        .setDepth(1);
      this.intermediatePortalHint = this.add
        .text(
          INTERMEDIATE_PORTAL_X,
          INTERMEDIATE_PORTAL_Y + INTERMEDIATE_PORTAL_HEIGHT / 2 + 10,
          "",
          createTextStyle({ fontSize: "12px", color: "#ff6b6b" })
        )
        .setOrigin(0.5, 0)
        .setDepth(1)
        .setVisible(false);
    }

    this.game.events.on("battle-ended", this.handleBattleEnded, this);
    this.events.on("mini-monster-clicked", this.handleMiniKill, this);
    this.input.keyboard!.on("keydown-F", this.handleForceEngage, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off("battle-ended", this.handleBattleEnded, this);
      this.input.keyboard!.off("keydown-F", this.handleForceEngage, this);
    });
  }

  update(time: number) {
    this.player.update();
    this.checkEncounters();
    this.updateYSort();
    this.updatePatrolActivity(time);
    this.updateForceEngageHint();
    this.checkTownPortal();
    this.checkIntermediatePortal();
  }

  // 마을 복귀 포탈 접촉 판정 — TownScene.checkPortal()과 동일한 bounds-intersection 패턴
  private checkTownPortal() {
    if (this.registry.get("uiPanelOpen")) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.townPortalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.scene.start("TownScene");
    }
  }

  // "오래된 숲" 포탈: 요건 미달이면 거리 기반으로 "아직 갈 수 없습니다" 안내만, 접촉 시 요건을
  // 충족했으면 실제로 전환한다 — TownScene의 checkPortal()과 동일하게 registry의 목적지 데이터를
  // mapSpawnPoints/mapBgmKey/currentMapId에 복사한 뒤 FieldScene을 재시작(scene.start는 같은
  // 씬이어도 완전히 재부트되므로 preload/create가 새 데이터로 다시 실행된다).
  private checkIntermediatePortal() {
    if (!this.intermediatePortalZone || !this.intermediatePortalHint) return;
    if (this.registry.get("uiPanelOpen")) return;

    const dist = Phaser.Math.Distance.Between(
      this.player.sprite.x,
      this.player.sprite.y,
      INTERMEDIATE_PORTAL_X,
      INTERMEDIATE_PORTAL_Y
    );
    const level = (this.registry.get("level") as number) ?? 1;
    const requiredLevel = (this.registry.get("intermediateFieldRequiredLevel") as number) ?? 5;
    const unlocked = level >= requiredLevel;

    if (dist > INTERMEDIATE_PORTAL_RANGE_PX) {
      this.intermediatePortalHint.setVisible(false);
    } else {
      this.intermediatePortalHint
        .setText(unlocked ? "" : `아직 갈 수 없습니다 (레벨 ${requiredLevel} 필요)`)
        .setVisible(!unlocked);
    }

    if (!unlocked) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.intermediatePortalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.registry.set("mapSpawnPoints", this.registry.get("intermediateMapSpawnPoints"));
      this.registry.set("mapBgmKey", this.registry.get("intermediateMapBgmKey"));
      this.registry.set("currentMapId", "intermediate-field");
      this.scene.start("FieldScene");
    }
  }

  // Y좌표가 클수록(화면 아래일수록) 앞에 그려지도록 매 프레임 depth 재정렬
  private updateYSort() {
    this.player.sprite.setDepth(DYNAMIC_DEPTH_BASE + this.player.sprite.y);
    for (const monster of this.spawner.getAll()) {
      monster.sprite.setDepth(DYNAMIC_DEPTH_BASE + monster.sprite.y);
      monster.syncAura();
    }
  }

  // 21단계(렉 개선): 화면(카메라 범위)에서 여유 거리보다 멀리 떨어진 몬스터는 순찰 이동을 멈춘다.
  // 매 프레임이 아니라 일정 간격으로만 확인한다.
  private updatePatrolActivity(time: number) {
    if (time < this.nextPatrolCheckAt) return;
    this.nextPatrolCheckAt = time + PATROL_CHECK_INTERVAL_MS;
    const view = this.cameras.main.worldView;
    const left = view.x - PATROL_ACTIVE_MARGIN_PX;
    const right = view.right + PATROL_ACTIVE_MARGIN_PX;
    const top = view.y - PATROL_ACTIVE_MARGIN_PX;
    const bottom = view.bottom + PATROL_ACTIVE_MARGIN_PX;
    for (const monster of this.spawner.getAll()) {
      const { x, y } = monster.sprite;
      monster.setPatrolActive(x >= left && x <= right && y >= top && y <= bottom);
    }
  }

  // 사거리 안의 "네임드" 몬스터 중 가장 가까운 것 하나. checkEncounters의 overlap 판정과는 별개 경로.
  // 커먼몹은 전투력비 판정 자체가 없어서(접촉 시 항상 즉시 진입) 강제로 걸 대상이 아니고,
  // 미니몹은 애초에 전투가 아니라 즉시처치라 강제 조우 개념이 적용되지 않는다.
  private findNearestMonsterInRange(): Monster | null {
    const playerX = this.player.sprite.x;
    const playerY = this.player.sprite.y;
    let nearest: Monster | null = null;
    let nearestDist = FORCE_ENGAGE_RANGE_PX;
    for (const monster of this.spawner.getAll()) {
      if (monster.config.monsterTier !== "named") continue;
      const dist = Phaser.Math.Distance.Between(playerX, playerY, monster.sprite.x, monster.sprite.y);
      if (dist <= nearestDist) {
        nearest = monster;
        nearestDist = dist;
      }
    }
    return nearest;
  }

  private updateForceEngageHint() {
    if (this.registry.get("uiPanelOpen")) {
      this.forceEngageHint.setVisible(false);
      return;
    }
    const target = this.findNearestMonsterInRange();
    if (!target) {
      this.forceEngageHint.setVisible(false);
      return;
    }
    this.forceEngageHint
      .setPosition(target.sprite.x, target.sprite.y - target.sprite.displayHeight / 2 - 6)
      .setDepth(DYNAMIC_DEPTH_BASE + target.sprite.y + 1)
      .setVisible(true);
  }

  // 전투력비 조건 없이 사거리 안 몬스터에게 바로 싸움을 거는 별도 입력 경로.
  // 기존 overlap 기반 자동 조우(checkEncounters/handleContact)는 그대로 두고 병행한다.
  private handleForceEngage() {
    if (this.registry.get("uiPanelOpen")) return;
    const target = this.findNearestMonsterInRange();
    if (!target) return;
    this.startBattle(target, true);
  }

  // physics.add.overlap은 겹쳐있는 동안 매 프레임 콜백이 오기 때문에 확률 조우가 사실상
  // 매번 재추첨돼 무의미해진다. 접촉 시작 시 한 번만 판정하고, 떨어지면 상태를 초기화한다.
  private checkEncounters() {
    // I/E/T/K 패널이 열려 있는 동안은 전투 진입 판정 자체를 굴리지 않는다
    if (this.registry.get("uiPanelOpen")) return;

    const playerBounds = this.player.sprite.getBounds();
    for (const monster of this.spawner.getAll()) {
      const overlapping = Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, monster.sprite.getBounds());
      if (overlapping && !this.contactedMonsterIds.has(monster.config.id)) {
        this.contactedMonsterIds.add(monster.config.id);
        this.handleContact(monster);
      } else if (!overlapping) {
        this.contactedMonsterIds.delete(monster.config.id);
      }
    }
  }

  // 몬스터 계층에 따라 완전히 다른 전투 경로로 분기(6단계 — CLAUDE.md "몬스터 전투 방식 3계층")
  private handleContact(monster: Monster) {
    if (monster.config.monsterTier === "mini") {
      this.handleMiniKill(monster);
      return;
    }
    if (monster.config.monsterTier === "common") {
      this.startQuickBattle(monster);
      return;
    }
    // named: 기존 전투력비 기반 조우 판정 그대로
    const combatPower = (this.registry.get("combatPower") as number) ?? 0;
    const ratio = combatPower / monster.config.baseMonsterPower;
    const encounter = resolveEncounter(ratio);
    if (!encounter.battle) return; // 통과 — 아무 반응 없음
    this.startBattle(monster, encounter.forced);
  }

  private startBattle(monster: Monster, forced: boolean) {
    if (!this.scene.isActive()) return;
    this.scene.pause();
    this.scene.launch("BattleScene", { monsterConfig: monster.config, forced });
  }

  // 커먼몹: 전투력비 판정 없이 항상 즉시 일필휘지전(퀵배틀) 진입 — BattleScene 전환 없이
  // React 오버레이(QuickBattlePanel)로 처리. FieldScene은 이벤트만 쏘고, 종료는 기존
  // 'battle-ended' 이벤트를 그대로 재사용하므로 별도 완료 핸들러가 필요 없다.
  private startQuickBattle(monster: Monster) {
    this.game.events.emit("quick-battle-started", { monsterConfig: monster.config });
  }

  // 미니몹: 접촉(overlap) 또는 클릭(mini-monster-clicked 이벤트) 둘 다 이 메서드로 합류.
  // 퀴즈 없이 즉시 처치 — 짧은 축소+페이드 연출 후 기존 spawner.defeat() 리스폰 타이머 재사용.
  private handleMiniKill(monster: Monster) {
    if (this.registry.get("uiPanelOpen")) return;
    const monsterId = monster.config.id;
    if (this.killingMonsterIds.has(monsterId)) return;
    this.killingMonsterIds.add(monsterId);
    this.contactedMonsterIds.delete(monsterId);

    // 클릭 즉시처치인데 소리/연출이 전혀 없어 "처치가 된 건지" 알기 어렵다는 피드백 — 처치
    // 확정 시점(서버 응답 대기 없이)에 바로 클릭음을 재생해 반응성을 확보한다.
    playSfx("itemAcquired");
    const killX = monster.sprite.x;
    const killY = monster.sprite.y;

    this.tweens.add({
      targets: monster.sprite,
      scale: 0,
      alpha: 0,
      duration: 150,
      onComplete: () => {
        this.spawner.defeat(monsterId);
        this.killingMonsterIds.delete(monsterId);
      },
    });

    this.updateMiniCombo();

    // 드랍 티어는 서버가 맵 데이터에서 직접 정한다 — 어느 스폰 포인트를 처치했는지만 알린다.
    void postWithAuth<MiniMonsterKillResult>("/api/miniMonster/kill", {
      mapId: (this.registry.get("currentMapId") as string | undefined) ?? "beginner-field",
      spawnIndex: spawnIndexFromMonsterId(monsterId),
    }).then((result) => {
      if (result.ok) {
        this.game.events.emit("mini-monster-drop", result.data);
        this.showMiniKillPopup(killX, killY, result.data);
      }
    });
  }

  // 처치 즉시(SFX)와 별개로, 서버가 실제 보상량을 알려주면 그 자리에 "+N" 텍스트를 띄워서
  // (콤보/잭팟 여부와 무관하게) 뭘 얼마나 먹었는지 눈으로 바로 확인할 수 있게 한다.
  private showMiniKillPopup(x: number, y: number, data: MiniMonsterKillResult) {
    const label = data.isJackpot ? `대박! +${data.dropAmount}` : `+${data.dropAmount}`;
    const text = this.add
      .text(x, y, label, createTextStyle({ fontSize: data.isJackpot ? "16px" : "13px", color: data.isJackpot ? "#ffe066" : "#c084fc" }))
      .setOrigin(0.5)
      .setDepth(1000);
    this.tweens.add({
      targets: text,
      y: y - 30,
      alpha: 0,
      duration: 700,
      ease: "Cubic.easeOut",
      onComplete: () => text.destroy(),
    });
  }

  private updateMiniCombo() {
    const now = this.time.now;
    this.miniComboCount = now <= this.miniComboExpiresAt ? this.miniComboCount + 1 : 1;
    this.miniComboExpiresAt = now + MINI_COMBO_WINDOW_MS;
  }

  // 미니몹 콤보 표시(순수 UX용, 실제 보상 계산은 서버). 니어미스 연출: 콤보가 곧 끊길 때 경고색.
  private miniComboBanner(): HudSnapshot["banner"] {
    const remaining = this.miniComboExpiresAt - this.time.now;
    if (this.miniComboCount === 0 || remaining <= 0) return null;
    return {
      text: `콤보 x${this.miniComboCount}`,
      color: remaining <= MINI_COMBO_NEAR_MISS_MS ? "#ff6b6b" : "#ffe066",
    };
  }

  getHudSnapshot(): HudSnapshot | null {
    if (!this.player || !this.spawner) return null;
    const currentMapId = (this.registry.get("currentMapId") as string | undefined) ?? "beginner-field";
    const style = FIELD_MINIMAP_STYLES[currentMapId] ?? FIELD_MINIMAP_STYLES["beginner-field"];

    const markers: MinimapMarker[] = this.spawner.getAll().map((monster) => ({
      kind: monster.config.monsterTier,
      x: monster.sprite.x,
      y: monster.sprite.y,
    }));
    markers.push({ kind: "portal", x: TOWN_PORTAL_X, y: TOWN_PORTAL_Y, width: TOWN_PORTAL_WIDTH, height: TOWN_PORTAL_HEIGHT });
    if (this.intermediatePortalZone) {
      markers.push({
        kind: "portal",
        x: INTERMEDIATE_PORTAL_X,
        y: INTERMEDIATE_PORTAL_Y,
        width: INTERMEDIATE_PORTAL_WIDTH,
        height: INTERMEDIATE_PORTAL_HEIGHT,
      });
    }

    return {
      title: style.title,
      hint: "방향키/WASD로 이동 · 몬스터에 닿으면 전투 · F: 강제로 싸움 걸기",
      groundColor: style.groundColor,
      worldWidth: FIELD_WORLD_WIDTH,
      worldHeight: FIELD_WORLD_HEIGHT,
      player: { x: this.player.sprite.x, y: this.player.sprite.y },
      view: cameraView(this),
      markers,
      banner: this.miniComboBanner(),
    };
  }

  private handleBattleEnded = (payload: BattleEndedPayload) => {
    if (payload.outcome === "cancelled") {
      // 접촉 중인 몬스터는 contactedMonsterIds에 남아 있어, 떨어졌다 다시 닿기 전엔 재조우하지 않는다.
      this.scene.resume();
      return;
    }
    if (payload.outcome === "win") {
      this.spawner.defeat(payload.monsterId);
      this.contactedMonsterIds.delete(payload.monsterId);
    } else {
      // 패배 시 마을로 돌려보내지 않고(왕복 이동은 포탈로만) 몬스터와 겹치지 않는 필드 스폰 지점으로 되돌린다.
      this.player.teleport(PLAYER_SPAWN_X, PLAYER_SPAWN_Y);
      this.contactedMonsterIds.clear();
    }
    this.scene.resume();
  };
}
