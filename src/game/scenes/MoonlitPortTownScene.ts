import Phaser from "phaser";
import {
  Player,
  preloadPlayerTextures,
  readCharacterAppearanceFromRegistry,
  readOutfitTierFromRegistry,
} from "../entities/Player";
import { GAME_HEIGHT, GAME_WIDTH } from "../constants";
import { setupWorldCamera, applyCrispFilter } from "../camera";
import { cameraView, ensureHudRunning, type HudSnapshot, type HudSource, type MinimapMarker } from "../hud";
import { playBgm } from "@/lib/bgm";
import type { CharacterAppearance } from "@/types/character";
import { createTextStyle } from "../textStyle";
import type { NpcDialoguePayload } from "@/types/dialogue";

// 13단계(신규 마을 파일럿: 달빛나루) — TownScene.ts의 구조를 그대로 재사용하되, 이번 요청 범위가
// "들어가서 NPC와 대화 나눌 수 있는 공간까지만"이라 명예의 전당/자모비/복장 선물/소품 등
// 첫마을의 부가 기능은 전부 옮기지 않았다(범위 제한, CLAUDE.md 참고).
const TILESET_KEY = "moonlit_port_tiles";
const TILE_SIZE = 32;

const MAP_COLS = GAME_WIDTH / TILE_SIZE; // 25
const MAP_ROWS = Math.ceil(GAME_HEIGHT / TILE_SIZE); // 19

// 타일 인덱스 — moonlit_port_tiles.png 좌→우 순서와 일치(3x1 그리드): 기본 돌바닥/별자리 문양/금빛 문양
const TILE_STONE = 0;
const TILE_DIAMOND = 1;
const TILE_GOLDEN = 2;

// FieldScene.buildFieldMapData()와 동일한 형태의 결정적 노이즈 스캐터 — 마을 하나 전체가 이미
// "돌바닥"이라 잔디/길 같은 구획 구분은 필요 없고, 밋밋해 보이지 않게 문양 타일만 낮은 밀도로 흩뿌린다.
function buildMoonlitPortMapData(): number[][] {
  const grid: number[][] = [];
  for (let row = 0; row < MAP_ROWS; row++) {
    const rowData: number[] = [];
    for (let col = 0; col < MAP_COLS; col++) {
      const diamondNoise = (row * 5 + col * 11) % 19;
      const goldenNoise = (row * 7 + col * 13) % 23;
      let tile = TILE_STONE;
      if (diamondNoise < 2) tile = TILE_DIAMOND;
      else if (goldenNoise < 2) tile = TILE_GOLDEN;
      rowData.push(tile);
    }
    grid.push(rowData);
  }
  return grid;
}

const PLAYER_SPAWN_X = GAME_WIDTH / 2;
const PLAYER_SPAWN_Y = GAME_HEIGHT - 100;

// FieldScene/TownScene과 동일한 Y-정렬 기준선
const DYNAMIC_DEPTH_BASE = 10;

// 첫마을로 돌아가는 포탈 — TownScene의 사냥터 입구 포탈과 동일한 자리(상단 중앙)에 배치해
// "포탈은 위쪽에 있다"는 기존 관례를 그대로 따른다. 레벨 게이팅 없음(왔던 길을 막을 이유가 없음).
const RETURN_PORTAL_X = GAME_WIDTH / 2;
const RETURN_PORTAL_Y = 80;
const RETURN_PORTAL_WIDTH = 140;
const RETURN_PORTAL_HEIGHT = 60;

const INTERACT_RANGE_PX = 60;

interface NpcDef {
  x: number;
  y: number;
  label: string;
  color: number;
  dialogue: string[];
  // 18단계: src/lib/npcVoiceCatalog.ts의 npcId와 일치해야 발음 듣기(🔊) 버튼이 뜬다.
  npcId?: string;
}

// worldbuilding.md "② 달빛나루" — 은가람(뱃사공, 감수성 풍부한 시인이었으나 꾸밈말을 잃어 팩트만
// 말함)과 달분이(주모, 다정하나 인사말을 잊어 엉뚱한 소리를 함). 두 NPC 모두 실제 기능(지역
// 이동/휴식 회복)은 이번 범위 밖이라 마지막 대사로만 "아직은 때가 아니다"라고 암시한다.
// 초상 원화(은가람/달분이 이미지)는 아직 raw-assets에 없어 색상 원 placeholder만 사용(portraitTextureKey
// 없음 — TownScene.createNpc()의 기존 폴백 분기와 동일 조건, 나중에 원화가 들어오면 그대로 붙일 수 있음).
const NPCS: NpcDef[] = [
  {
    x: 260,
    y: 320,
    label: "뱃사공 은가람",
    color: 0x60a5fa,
    dialogue: [
      "어서 오시오. 나는 이 나루터의 뱃사공, 은가람이오.",
      "강물이... 참... 하군. 그, 뭐라고 해야 하나. 아무튼 오늘도 흐르고 있소.",
      "예전엔 저 물빛을 보고 시 한 수를 짓곤 했는데, 지금은... 그냥 물이오.",
      "다른 마을로 배를 띄워줄 수 있을 것 같긴 한데... 아직은 때가 아닌 듯하오.",
    ],
    npcId: "moonlit_eun_garam",
  },
  {
    x: 540,
    y: 320,
    label: "주모 달분이",
    color: 0xfbbf24,
    dialogue: [
      "어서... 아니, 그, 밥은 드셨소? 아 이게 아니고...",
      "여기 앉아 좀 쉬었다 가시게. 몸이 근질근질하지 않다면 말이지만.",
      "예전엔 '먼 길 오시느라 고생하셨습니다' 뭐 그런 말을 했었다는데... 지금은 입에서 나오는 대로 할 수밖에.",
      "다음에 올 때는 여기서 몸도 마음도 풀 수 있게 해주고 싶은데, 아직은 그럴 재간이 없구려.",
    ],
    npcId: "moonlit_dal_buni",
  },
];

export class MoonlitPortTownScene extends Phaser.Scene implements HudSource {
  private player!: Player;
  private returnPortalZone!: Phaser.GameObjects.Rectangle;
  private interactHint!: Phaser.GameObjects.Text;
  private playerAppearance!: CharacterAppearance;
  private playerOutfitTier = 1;

  constructor() {
    super("MoonlitPortTownScene");
  }

  preload() {
    const appearance = readCharacterAppearanceFromRegistry(this);
    preloadPlayerTextures(this, appearance.gender, appearance.hairStyle, appearance.eyeShape);
    if (!this.textures.exists(TILESET_KEY)) {
      this.load.image(TILESET_KEY, `/assets/tilesets/moonlit_port/${TILESET_KEY}.png`);
    }
  }

  create() {
    applyCrispFilter(this, TILESET_KEY);
    const map = this.make.tilemap({ data: buildMoonlitPortMapData(), tileWidth: TILE_SIZE, tileHeight: TILE_SIZE });
    const tileset = map.addTilesetImage(TILESET_KEY, TILESET_KEY, TILE_SIZE, TILE_SIZE, 0, 0);
    if (tileset) map.createLayer(0, tileset, 0, 0);

    this.physics.world.setBounds(0, 0, GAME_WIDTH, GAME_HEIGHT);

    const appearance = readCharacterAppearanceFromRegistry(this);
    this.playerAppearance = appearance;
    this.playerOutfitTier = readOutfitTierFromRegistry(this);
    this.player = new Player(this, PLAYER_SPAWN_X, PLAYER_SPAWN_Y, appearance, this.playerOutfitTier);
    setupWorldCamera(this, this.player.sprite, GAME_WIDTH, GAME_HEIGHT);
    ensureHudRunning(this);

    NPCS.forEach((npc) => this.createNpc(npc));

    this.returnPortalZone = this.add
      .rectangle(RETURN_PORTAL_X, RETURN_PORTAL_Y, RETURN_PORTAL_WIDTH, RETURN_PORTAL_HEIGHT, 0x60a5fa, 0.25)
      .setStrokeStyle(2, 0x60a5fa, 0.8)
      .setDepth(1);
    this.add
      .text(
        RETURN_PORTAL_X,
        RETURN_PORTAL_Y - RETURN_PORTAL_HEIGHT / 2 - 12,
        "첫마을로",
        createTextStyle({ fontSize: "12px", color: "#ffe066" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);
    this.add
      .text(
        RETURN_PORTAL_X,
        RETURN_PORTAL_Y + RETURN_PORTAL_HEIGHT / 2 + 12,
        "포탈에 닿으면 첫마을로 돌아갑니다",
        createTextStyle({ fontSize: "12px", color: "#ffffff" })
      )
      .setOrigin(0.5, 0)
      .setDepth(1);

    // 화면 고정 안내 문구는 HudScene이 그린다(getHudSnapshot 참고).
    this.interactHint = this.add
      .text(0, 0, "F: 이야기하기", createTextStyle({ fontSize: "12px", color: "#ffe066", stroke: "#000000", strokeThickness: 3 }))
      .setOrigin(0.5, 0)
      .setDepth(1000)
      .setVisible(false);

    this.input.keyboard!.on("keydown-F", this.handleInteract, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard!.off("keydown-F", this.handleInteract, this);
    });

    // 달빛나루 전용 BGM은 아직 없음(data/raw-assets/bgm/에도 후보 없음) — 첫마을과 동일한
    // town_common을 재사용(MapBgmKey에 신규 값을 추가하려면 전용 트랙이 먼저 필요, 다음 확장 시 고려).
    playBgm("town_common");
  }

  update() {
    this.player.update();
    this.player.sprite.setDepth(DYNAMIC_DEPTH_BASE + this.player.sprite.y);
    this.checkReturnPortal();
    this.updateInteractHint();
  }

  getHudSnapshot(): HudSnapshot | null {
    if (!this.player) return null;
    return {
      title: "달빛나루",
      hint: "방향키/WASD로 이동 · F: NPC와 이야기하기 · 위쪽 포탈로 첫마을",
      groundColor: 0x34405e,
      worldWidth: GAME_WIDTH,
      worldHeight: GAME_HEIGHT,
      player: { x: this.player.sprite.x, y: this.player.sprite.y },
      view: cameraView(this),
      markers: [
        ...NPCS.map((npc): MinimapMarker => ({ kind: "npc", x: npc.x, y: npc.y })),
        {
          kind: "portal",
          x: RETURN_PORTAL_X,
          y: RETURN_PORTAL_Y,
          width: RETURN_PORTAL_WIDTH,
          height: RETURN_PORTAL_HEIGHT,
        },
      ],
      banner: null,
    };
  }

  // TownScene.createNpc()와 동일한 규칙: portraitTextureKey가 없으면(이 마을 NPC 2종은 아직
  // 원화가 없음) 색상 원 placeholder로 그린다.
  private createNpc(npc: NpcDef) {
    const depth = DYNAMIC_DEPTH_BASE + npc.y - 1;
    this.add.circle(npc.x, npc.y, 14, npc.color).setDepth(depth);
    this.add
      .text(npc.x, npc.y - 14 - 10, npc.label, createTextStyle({ fontSize: "12px", color: "#ffe066" }))
      .setOrigin(0.5, 1)
      .setDepth(depth);
  }

  private checkReturnPortal() {
    if (this.registry.get("uiPanelOpen")) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.returnPortalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.scene.start("TownScene");
    }
  }

  private findNearestNpc(): NpcDef | null {
    const playerX = this.player.sprite.x;
    const playerY = this.player.sprite.y;
    let nearest: NpcDef | null = null;
    let nearestDist = INTERACT_RANGE_PX;
    for (const npc of NPCS) {
      const dist = Phaser.Math.Distance.Between(playerX, playerY, npc.x, npc.y);
      if (dist <= nearestDist) {
        nearest = npc;
        nearestDist = dist;
      }
    }
    return nearest;
  }

  private updateInteractHint() {
    if (this.registry.get("uiPanelOpen")) {
      this.interactHint.setVisible(false);
      return;
    }
    const nearest = this.findNearestNpc();
    if (!nearest) {
      this.interactHint.setVisible(false);
      return;
    }
    // NPC 발밑(색상 원 반지름 14) 아래 — 머리 위 이름표를 가리지 않게.
    this.interactHint.setPosition(nearest.x, nearest.y + 14 + 6).setVisible(true);
  }

  private handleInteract() {
    if (this.registry.get("uiPanelOpen")) return;
    const npc = this.findNearestNpc();
    if (!npc) return;

    const payload: NpcDialoguePayload = {
      label: npc.label,
      color: npc.color,
      lines: npc.dialogue,
      playerAppearance: this.playerAppearance,
      playerOutfitTier: this.playerOutfitTier,
      npcId: npc.npcId,
    };
    this.game.events.emit("npc-dialogue-opened", payload);
  }
}
