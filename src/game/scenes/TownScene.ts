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

// 첫마을.png(원본 타일셋 시트, 128px 그리드)에서 잔디/돌길/울타리 3종만 32px로 잘라 만든
// 미니 타일셋(scripts 없이 1회성 sharp 스크립트로 생성, public/assets/tilesets/town/town_tiles.png).
// 원본을 통째로 배경 이미지로 늘려 쓰던 방식(타일 그리드가 그대로 드러나는 문제)을 실제
// Phaser Tilemap API 기반 타일 배치로 교체.
const TILESET_KEY = "town_tiles";
const TILE_SIZE = 32;

const MAP_COLS = GAME_WIDTH / TILE_SIZE; // 25
const MAP_ROWS = Math.ceil(GAME_HEIGHT / TILE_SIZE); // 19

// 타일 인덱스 — town_tiles.png의 좌→우 순서와 일치(3x1 그리드)
const TILE_GRASS = 0;
const TILE_PATH = 1;
const TILE_FENCE = 2;

// 스폰~포탈을 잇는 중앙 돌길(3칸 폭)
const PATH_COL_START = 11;
const PATH_COL_END = 13; // inclusive

function buildTownMapData(): number[][] {
  const grid: number[][] = [];
  for (let row = 0; row < MAP_ROWS; row++) {
    const rowData: number[] = [];
    for (let col = 0; col < MAP_COLS; col++) {
      const isPathCol = col >= PATH_COL_START && col <= PATH_COL_END;
      rowData.push(isPathCol ? TILE_PATH : TILE_GRASS);
    }
    grid.push(rowData);
  }
  // 맨 윗줄은 마을 경계 울타리 — 돌길이 지나가는 칸만 비워 입구처럼 보이게 함
  for (let col = 0; col < MAP_COLS; col++) {
    if (col < PATH_COL_START || col > PATH_COL_END) {
      grid[0][col] = TILE_FENCE;
    }
  }
  return grid;
}

const PLAYER_SPAWN_X = GAME_WIDTH / 2;
const PLAYER_SPAWN_Y = GAME_HEIGHT - 100;

// FieldScene과 동일한 Y-정렬 기준선(플레이어가 항상 타일맵보다 위에 오도록)
const DYNAMIC_DEPTH_BASE = 10;

// 12.14단계: 지도 위 NPC 초상 이미지 표시 높이 — Player.ts의 DISPLAY_HEIGHT(40)와 비슷한
// 크기감을 주되, NPC가 살짝 더 존재감 있게 보이도록 약간 크게.
const NPC_DISPLAY_HEIGHT = 48;

// 사냥터 입구 포탈 존 — 돌길이 끝나는 위쪽 울타리 입구 자리에 배치, 접촉 시 FieldScene으로 전환
// (트랙 기본 필드로 — 중급/고급을 다녀온 뒤에도 registry를 defaultMapId 등으로 재설정 후 전환)
const PORTAL_X = GAME_WIDTH / 2;
const PORTAL_Y = 80;
const PORTAL_WIDTH = 140;
const PORTAL_HEIGHT = 60;

// "폐허 유적(고급)" 포탈 — 다른 NPC/명예의전당/사냥터 입구와 100px 이상 이격된 자리.
// FieldScene의 "오래된 숲" 포탈과 동일한 패턴(요건 미달이면 안내만, 충족+접촉 시 실제 전환).
const ADVANCED_PORTAL_X = 720;
const ADVANCED_PORTAL_Y = 180;
const ADVANCED_PORTAL_WIDTH = 140;
const ADVANCED_PORTAL_HEIGHT = 60;
const ADVANCED_PORTAL_RANGE_PX = 90;

// 13단계(신규 마을 파일럿: 달빛나루) — "폐허 유적" 포탈과 동일한 요건 미달 안내 패턴(거리 기반
// 힌트 + bounds-intersection 전환)을 재사용하되, 목적지가 FieldScene이 아니라 별도 TownScene 계열
// 씬(MoonlitPortTownScene)이라 registry의 mapSpawnPoints/mapBgmKey/currentMapId를 건드리지 않고
// this.scene.start()로 바로 전환한다(마을↔마을 이동은 사냥터 맵 데이터와 무관).
const MOONLIT_PORT_PORTAL_X = 700;
const MOONLIT_PORT_PORTAL_Y = 70;
const MOONLIT_PORT_PORTAL_WIDTH = 120;
const MOONLIT_PORT_PORTAL_HEIGHT = 50;
const MOONLIT_PORT_PORTAL_RANGE_PX = 90;

// 12.12단계: 첫마을 추가 소품 — 순수 장식(충돌/상호작용 없음), NPC/포탈/명예의전당과
// 최소 70px 이상 이격된 빈 공간에 배치해 기존 단조로운 배치를 보완한다.
// displayWidth는 원본 비율을 유지한 채 폭 기준으로 스케일(캐릭터 표시 높이 40px 대비
// 자연스러운 크기로 오프라인에서 비교하며 결정한 값).
interface TownPropDef {
  x: number;
  y: number;
  textureKey: string;
  displayWidth: number;
}

const TOWN_PROPS: TownPropDef[] = [
  { x: 270, y: 140, textureKey: "sign_village", displayWidth: 34 },
  { x: 150, y: 190, textureKey: "cherry_tree", displayWidth: 56 },
  { x: 140, y: 280, textureKey: "sign_market", displayWidth: 34 },
  { x: 280, y: 450, textureKey: "bench", displayWidth: 60 },
  { x: 470, y: 320, textureKey: "stone_lantern", displayWidth: 28 },
  { x: 660, y: 330, textureKey: "well", displayWidth: 55 },
  { x: 700, y: 500, textureKey: "haystack", displayWidth: 50 },
];

interface NpcDef {
  x: number;
  y: number;
  label: string;
  color: number;
  dialogue: string[];
  // 12.11단계: 초상 이미지 텍스처 키(preload에서 로드됨) — 없으면 DialoguePanel이 color 원으로 폴백.
  portraitTextureKey?: string;
  // 18단계: src/lib/npcVoiceCatalog.ts의 npcId와 일치해야 발음 듣기(🔊) 버튼이 뜬다.
  npcId?: string;
}

// CLAUDE.md "첫마을 NPC 예시" 그대로 — 진화형 대화는 이후 단계, 이번엔 고정 대사만.
// 좌표는 전부 돌길(x 352~448)과 상단 울타리(y 0~32) 밖 잔디 위로 지정.
// dialogue는 배열 — 한지 대화창(DialoguePanel)에서 클릭/스페이스로 한 줄씩 넘겨가며 보여준다.
const NPCS: NpcDef[] = [
  {
    x: 200,
    y: 320,
    label: "방물장수",
    color: 0xffcc66,
    // 23단계부터 말을 걸면 대사 대신 꾸미기 상점이 열린다(handleInteract) — 이 줄은 상점 머리말과 같은 문장.
    dialogue: ["어서 오세요! 오늘은 좋은 물건이 들어왔답니다."],
    portraitTextureKey: "npc_peddler",
    npcId: "npc_peddler",
  },
  {
    x: 600,
    y: 260,
    label: "옛이야기 할머니",
    color: 0xc9a86a,
    dialogue: ["옛날 옛적, 말들이 살아 숨쉬던 시절이 있었단다..."],
    portraitTextureKey: "npc_storyteller_grandma",
    npcId: "npc_storyteller_grandma",
  },
  {
    x: 620,
    y: 460,
    label: "서당 훈장님",
    color: 0x8fd694,
    // 22단계: 두 번째 줄은 학생마다 복습할 단어 수에 따라 달라진다(teacherLines 참고), 관리자는
    // 대사 대신 문제 관리 창이 열린다.
    dialogue: ["글공부는 꾸준함이 최고니라."],
    portraitTextureKey: "npc_teacher",
    npcId: "npc_teacher",
  },
];

// 22단계: 서당 훈장님 — 관리자에겐 문제 관리 창, 학생에겐 오늘 복습할 단어 수를 알려준다.
const TEACHER_NPC_ID = "npc_teacher";
// 23단계: 방물장수 — 골드로 꾸미기 아이템(펫/오라)을 파는 상점.
const PEDDLER_NPC_ID = "npc_peddler";

function teacherReviewLine(dueCount: number): string {
  if (dueCount > 0) {
    return `오늘 복습할 단어가 ${dueCount}개 있구나. 사냥터에서 몬스터를 물리치며 다시 익혀 보거라.`;
  }
  return "복습할 단어는 다 익혔구나, 기특하구나. 사냥터에서 새 단어를 만나 보거라.";
}

// 23단계(인증샷 공간): 벚나무 옆 포토존 — F로 기념사진(PhotoBoothPanel) 열기. 벚나무/표지판/방물장수와
// 90px 이상 떨어진 자리.
const PHOTO_ZONE_X = 240;
const PHOTO_ZONE_Y = 230;
const PHOTO_ZONE_WIDTH = 46;
const PHOTO_ZONE_HEIGHT = 34;

// 명예의 전당 표지 — 돌길/NPC/포탈과 안 겹치는 좌하단
const HALL_OF_FAME_X = 150;
const HALL_OF_FAME_Y = 530;

// 통합 상호작용(F키) 사거리 — FieldScene의 FORCE_ENGAGE_RANGE_PX와 동일 값
const INTERACT_RANGE_PX = 60;
// F키 안내는 대상 발밑 아래에 띄운다 — 머리 위에 두면 이름표를 가린다는 피드백(21단계).
const INTERACT_HINT_GAP = 6;

// 11단계: 레벨 5/10 복장 선물 이벤트 — 자모비가 플레이어 스폰 근처(NPC/포탈/명예의전당과
// 안 겹치는 자리)에 나타난다. TutorialScene의 자모비 등장 애니메이션과 완전히 같은 자산/패턴을
// 재사용하되, 여기서는 상시 존재하는 가이드가 아니라 대기 중인 선물이 있을 때만 스폰되는
// 1회성 이벤트 오브젝트다(대사가 끝나면 destroy).
const JAMOBI_SPRITESHEET_KEY = "jamobi_intro_spritesheet";
const JAMOBI_IDLE_KEY = "jamobi_idle";
const JAMOBI_FRAME_WIDTH = 128;
const JAMOBI_FRAME_HEIGHT = 128;
const JAMOBI_FRAME_COUNT = 15;
const JAMOBI_FPS = 10;
const JAMOBI_ANIM_KEY = "jamobi-intro";
const JAMOBI_DISPLAY_HEIGHT = 72;
const OUTFIT_GIFT_X = GAME_WIDTH / 2;
const OUTFIT_GIFT_Y = 400;

// 12.14단계: 세계관 설명(TutorialScene, 최초 로그인 1회)과 별개로, 이후 마을에 들어올 때마다
// 자모비가 짧은 랜덤 인사말을 건네는 상시 NPC. 기존 NPC/포탈/소품/OUTFIT_GIFT 스폰 지점과
// 전부 안전 거리(70px+) 확보한 좌표.
const JAMOBI_NPC_X = 500;
const JAMOBI_NPC_Y = 450;
const JAMOBI_GREETINGS = [
  "오늘도 좋은 하루야! 잃어버린 단어를 찾으러 가볼까?",
  "훈민의 눈은 여전히 잘 빛나고 있네, 기특해라.",
  "먹물 불가사리가 오늘도 어딘가에서 말들을 삼키고 있을 거야 — 조심해!",
  "자모는 잘 모으고 있어? 부족하면 몬스터를 더 물리쳐봐.",
  "가끔은 마을 사람들이랑 이야기도 나눠봐, 다들 반가워할 거야.",
  "네가 있어서 세상이 조금씩 다시 말문이 트이고 있는 것 같아.",
  "오늘 컨디션 어때? 무리하지 말고 천천히 해도 괜찮아.",
  "새로운 단어를 완성할 때마다 나도 왠지 힘이 나!",
];

type Interactable = { kind: "npc"; npc: NpcDef } | { kind: "hallOfFame" } | { kind: "jamobi" } | { kind: "photoZone" };

const INTERACT_HINT_TEXT: Record<Interactable["kind"], string> = {
  npc: "F: 이야기하기",
  jamobi: "F: 이야기하기",
  hallOfFame: "F: 명예의 전당 보기",
  photoZone: "F: 기념사진 찍기",
};

export class TownScene extends Phaser.Scene implements HudSource {
  private player!: Player;
  private portalZone!: Phaser.GameObjects.Rectangle;
  private portalHint!: Phaser.GameObjects.Text;
  private advancedPortalZone!: Phaser.GameObjects.Rectangle;
  private advancedPortalHint!: Phaser.GameObjects.Text;
  private moonlitPortPortalZone!: Phaser.GameObjects.Rectangle;
  private moonlitPortPortalHint!: Phaser.GameObjects.Text;
  private interactHint!: Phaser.GameObjects.Text;
  private playerAppearance!: CharacterAppearance;
  private playerOutfitTier = 1;
  private hallOfFamePosition = { x: HALL_OF_FAME_X, y: HALL_OF_FAME_Y };
  private giftJamobiSprite: Phaser.GameObjects.Sprite | null = null;
  private giftJamobiLabel: Phaser.GameObjects.Text | null = null;

  constructor() {
    super("TownScene");
  }

  preload() {
    const appearance = readCharacterAppearanceFromRegistry(this);
    preloadPlayerTextures(this, appearance.gender, appearance.hairStyle, appearance.eyeShape);
    if (!this.textures.exists(TILESET_KEY)) {
      this.load.image(TILESET_KEY, `/assets/tilesets/town/${TILESET_KEY}.png`);
    }
    // 12.11단계에서 대화창(DialoguePanel) 초상만 실제 이미지로 교체하고 필드 위 표시는 원
    // placeholder로 남겨뒀었는데, 12.14단계에서 지도 위에도 같은 이미지를 그대로 쓰도록 확장
    // (createNpc() 참고) — 미리 로드해두는 텍스처는 두 용도(초상+필드 스프라이트) 공용.
    for (const npc of NPCS) {
      if (npc.portraitTextureKey && !this.textures.exists(npc.portraitTextureKey)) {
        this.load.image(npc.portraitTextureKey, `/assets/npcs/${npc.portraitTextureKey}.png`);
      }
    }
    // 12.12단계: 첫마을 추가 소품
    for (const prop of TOWN_PROPS) {
      if (!this.textures.exists(prop.textureKey)) {
        this.load.image(prop.textureKey, `/assets/tilesets/town/props/${prop.textureKey}.png`);
      }
    }
    // 12.14단계: 자모비가 상시 마을 NPC(랜덤 인사말)로 승격되면서 idle 이미지는 매번 로드—
    // 등장 애니메이션(스프라이트시트)만 대기 중인 복장 선물이 있을 때(11단계 이벤트) 조건부 로드.
    if (!this.textures.exists(JAMOBI_IDLE_KEY)) {
      this.load.image(JAMOBI_IDLE_KEY, "/assets/npcs/jamobi_idle.png");
    }
    const pendingTier = this.registry.get("characterPendingOutfitTier") as number | null | undefined;
    if (pendingTier && !this.textures.exists(JAMOBI_SPRITESHEET_KEY)) {
      this.load.spritesheet(JAMOBI_SPRITESHEET_KEY, "/assets/npcs/jamobi_intro_spritesheet.png", {
        frameWidth: JAMOBI_FRAME_WIDTH,
        frameHeight: JAMOBI_FRAME_HEIGHT,
      });
    }
  }

  create() {
    applyCrispFilter(this, TILESET_KEY);
    const map = this.make.tilemap({ data: buildTownMapData(), tileWidth: TILE_SIZE, tileHeight: TILE_SIZE });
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
    TOWN_PROPS.forEach((prop) => this.createTownProp(prop));
    this.createJamobiNpc();
    this.createPhotoZone();

    this.portalZone = this.add
      .rectangle(PORTAL_X, PORTAL_Y, PORTAL_WIDTH, PORTAL_HEIGHT, 0x60a5fa, 0.25)
      .setStrokeStyle(2, 0x60a5fa, 0.8)
      .setDepth(1);
    this.add
      .text(
        PORTAL_X,
        PORTAL_Y - PORTAL_HEIGHT / 2 - 12,
        "사냥터 입구",
        createTextStyle({ fontSize: "12px", color: "#ffe066" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);
    this.portalHint = this.add
      .text(
        PORTAL_X,
        PORTAL_Y + PORTAL_HEIGHT / 2 + 12,
        "포탈에 닿으면 사냥터로 이동합니다",
        createTextStyle({
          fontSize: "12px",
          color: "#ffffff",
        })
      )
      .setOrigin(0.5, 0)
      .setDepth(1);

    // "폐허 유적(고급)" 포탈 — 요건 미달이면 안내만, 충족+접촉 시 실제 전환(checkAdvancedPortal 참고)
    this.advancedPortalZone = this.add
      .rectangle(ADVANCED_PORTAL_X, ADVANCED_PORTAL_Y, ADVANCED_PORTAL_WIDTH, ADVANCED_PORTAL_HEIGHT, 0x666666, 0.25)
      .setStrokeStyle(2, 0x999999, 0.8)
      .setDepth(1);
    this.add
      .text(
        ADVANCED_PORTAL_X,
        ADVANCED_PORTAL_Y - ADVANCED_PORTAL_HEIGHT / 2 - 10,
        "폐허 유적",
        createTextStyle({ fontSize: "12px", color: "#999999" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);
    this.advancedPortalHint = this.add
      .text(
        ADVANCED_PORTAL_X,
        ADVANCED_PORTAL_Y + ADVANCED_PORTAL_HEIGHT / 2 + 10,
        "",
        createTextStyle({ fontSize: "12px", color: "#ff6b6b" })
      )
      .setOrigin(0.5, 0)
      .setDepth(1)
      .setVisible(false);

    // "달빛나루" 포탈 — 요건 미달이면 안내만, 충족+접촉 시 MoonlitPortTownScene으로 전환(checkMoonlitPortPortal 참고)
    this.moonlitPortPortalZone = this.add
      .rectangle(
        MOONLIT_PORT_PORTAL_X,
        MOONLIT_PORT_PORTAL_Y,
        MOONLIT_PORT_PORTAL_WIDTH,
        MOONLIT_PORT_PORTAL_HEIGHT,
        0x818cf8,
        0.25
      )
      .setStrokeStyle(2, 0xa5b4fc, 0.8)
      .setDepth(1);
    this.add
      .text(
        MOONLIT_PORT_PORTAL_X,
        MOONLIT_PORT_PORTAL_Y - MOONLIT_PORT_PORTAL_HEIGHT / 2 - 10,
        "달빛나루",
        createTextStyle({ fontSize: "12px", color: "#a5b4fc" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);
    this.moonlitPortPortalHint = this.add
      .text(
        MOONLIT_PORT_PORTAL_X,
        MOONLIT_PORT_PORTAL_Y + MOONLIT_PORT_PORTAL_HEIGHT / 2 + 10,
        "",
        createTextStyle({ fontSize: "12px", color: "#ff6b6b" })
      )
      .setOrigin(0.5, 0)
      .setDepth(1)
      .setVisible(false);

    // 명예의 전당 표지 — placeholder(별 모양 대신 사각형+라벨), F키로 상호작용하면 React 패널 오픈
    this.add
      .rectangle(HALL_OF_FAME_X, HALL_OF_FAME_Y, 40, 40, 0xfbbf24, 0.3)
      .setStrokeStyle(2, 0xfbbf24, 0.9)
      .setDepth(DYNAMIC_DEPTH_BASE + HALL_OF_FAME_Y - 1);
    this.add
      .text(
        HALL_OF_FAME_X,
        HALL_OF_FAME_Y - 30,
        "명예의 전당",
        createTextStyle({ fontSize: "12px", color: "#fbbf24" })
      )
      .setOrigin(0.5)
      .setDepth(DYNAMIC_DEPTH_BASE + HALL_OF_FAME_Y - 1);

    // 화면 고정 안내 문구는 HudScene이 그린다(getHudSnapshot 참고).
    this.interactHint = this.add
      .text(0, 0, "F: 이야기하기", createTextStyle({ fontSize: "12px", color: "#ffe066", stroke: "#000000", strokeThickness: 3 }))
      .setOrigin(0.5, 0)
      .setDepth(1000)
      .setVisible(false);

    this.input.keyboard!.on("keydown-F", this.handleInteract, this);
    this.game.events.on("outfit-gift-claimed", this.handleOutfitGiftClaimed, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard!.off("keydown-F", this.handleInteract, this);
      this.game.events.off("outfit-gift-claimed", this.handleOutfitGiftClaimed, this);
    });

    playBgm("town_common");

    // 11단계: 대기 중인 복장 선물이 있으면(레벨 5/10을 방금 넘겼는데 아직 대사를 못 본 상태)
    // 마을 진입 즉시 자모비 등장 이벤트를 시작한다.
    const pendingTier = this.registry.get("characterPendingOutfitTier") as number | null | undefined;
    if (pendingTier) {
      this.startOutfitGiftEvent(pendingTier);
    } else if (this.registry.get("hasSeenIntro") && !this.registry.get("jamobiSessionGreeted")) {
      // 12.14단계: 최초 로그인(TutorialScene의 세계관 설명)은 별도로 처리되고 그때 이미 이
      // 플래그가 true로 세팅돼 있어 여기서 중복 인사가 뜨지 않는다(registry.set 위치는
      // TutorialScene.playIntroSequence 참고) — 그 외 이번 페이지 로드에서 마을에 처음
      // 들어온 순간에만 랜덤 인사말을 자동으로 연다. 복장 선물 이벤트와 동시에 뜨지 않도록
      // pendingTier 분기와 상호 배타적으로 둔다.
      //
      // hasSeenIntro 체크가 반드시 필요한 이유: config.ts의 부팅 기본 씬이 TownScene이라,
      // 신규 유저도 컷신/튜토리얼로 리다이렉트되기 전에 TownScene.create()가 한 번 실행된다
      // (play/page.tsx가 useEffect로 scene.stop("TownScene")+scene.start("TutorialScene")을
      // 호출하기까지 아주 짧은 순간). 이 체크 없이는 그 찰나의 TownScene 부팅에서 인사말
      // 대화창이 컷신과 동시에 떠버리는 버그가 실제로 재현됐다(hasSeenIntro=false인 신규
      // 유저는 이 자동 인사 자체를 건너뛰고, 어차피 곧이어 진짜 튜토리얼 설명을 받는다).
      this.registry.set("jamobiSessionGreeted", true);
      this.openJamobiGreeting();
    }
  }

  // 12.14단계: 상시 마을 NPC 자모비 스프라이트 — 다른 NPC와 달리 대사가 고정 배열이 아니라
  // 매번 랜덤(openJamobiGreeting)이라 NPCS 배열/NpcDef 구조에 억지로 끼워 넣지 않고 별도로 둔다.
  // 23단계(인증샷 공간): 포토존 — 전용 그림 없이 나무 액자 모양을 그리고 이름표를 단다.
  private createPhotoZone() {
    const depth = DYNAMIC_DEPTH_BASE + PHOTO_ZONE_Y - 1;
    const left = PHOTO_ZONE_X - PHOTO_ZONE_WIDTH / 2;
    const top = PHOTO_ZONE_Y - PHOTO_ZONE_HEIGHT / 2;
    this.add
      .graphics()
      .fillStyle(0xfff3d6, 0.55)
      .fillRect(left, top, PHOTO_ZONE_WIDTH, PHOTO_ZONE_HEIGHT)
      .lineStyle(4, 0x6b4423, 1)
      .strokeRect(left, top, PHOTO_ZONE_WIDTH, PHOTO_ZONE_HEIGHT)
      .lineStyle(1, 0xffe066, 0.9)
      .strokeRect(left + 4, top + 4, PHOTO_ZONE_WIDTH - 8, PHOTO_ZONE_HEIGHT - 8)
      .setDepth(depth);
    this.add
      .text(PHOTO_ZONE_X, PHOTO_ZONE_Y, "📷", createTextStyle({ fontSize: "16px" }))
      .setOrigin(0.5)
      .setDepth(depth);
    this.add
      .text(PHOTO_ZONE_X, top - 6, "포토존", createTextStyle({ fontSize: "12px", color: "#ffe066" }))
      .setOrigin(0.5, 1)
      .setDepth(depth);
  }

  private createJamobiNpc() {
    if (!this.textures.exists(JAMOBI_IDLE_KEY)) return;
    const depth = DYNAMIC_DEPTH_BASE + JAMOBI_NPC_Y - 1;
    const sprite = this.add.image(JAMOBI_NPC_X, JAMOBI_NPC_Y, JAMOBI_IDLE_KEY).setDepth(depth);
    sprite.setScale(JAMOBI_DISPLAY_HEIGHT / sprite.height);
    this.add
      .text(
        JAMOBI_NPC_X,
        JAMOBI_NPC_Y - sprite.displayHeight / 2 - 10,
        "자모비",
        createTextStyle({ fontSize: "12px", color: "#7dd3fc" })
      )
      .setOrigin(0.5, 1)
      .setDepth(depth);
  }

  update() {
    this.player.update();
    this.player.sprite.setDepth(DYNAMIC_DEPTH_BASE + this.player.sprite.y);
    this.checkPortal();
    this.checkAdvancedPortal();
    this.checkMoonlitPortPortal();
    this.updateInteractHint();
  }

  getHudSnapshot(): HudSnapshot | null {
    if (!this.player) return null;
    const markers: MinimapMarker[] = [
      ...NPCS.map((npc): MinimapMarker => ({ kind: "npc", x: npc.x, y: npc.y })),
      { kind: "npc", x: JAMOBI_NPC_X, y: JAMOBI_NPC_Y },
      { kind: "landmark", x: HALL_OF_FAME_X, y: HALL_OF_FAME_Y },
      { kind: "landmark", x: PHOTO_ZONE_X, y: PHOTO_ZONE_Y },
      { kind: "portal", x: PORTAL_X, y: PORTAL_Y, width: PORTAL_WIDTH, height: PORTAL_HEIGHT },
      {
        kind: "portal",
        x: ADVANCED_PORTAL_X,
        y: ADVANCED_PORTAL_Y,
        width: ADVANCED_PORTAL_WIDTH,
        height: ADVANCED_PORTAL_HEIGHT,
      },
      {
        kind: "portal",
        x: MOONLIT_PORT_PORTAL_X,
        y: MOONLIT_PORT_PORTAL_Y,
        width: MOONLIT_PORT_PORTAL_WIDTH,
        height: MOONLIT_PORT_PORTAL_HEIGHT,
      },
    ];
    return {
      title: "첫마을",
      hint: "방향키/WASD로 이동 · 위쪽 포탈로 사냥터 입장 · F: NPC와 이야기하기",
      groundColor: 0x3f7a35,
      worldWidth: GAME_WIDTH,
      worldHeight: GAME_HEIGHT,
      player: { x: this.player.sprite.x, y: this.player.sprite.y },
      view: cameraView(this),
      markers,
      banner: null,
    };
  }

  // 12.14단계: portraitTextureKey가 로드돼 있으면(현재 3종 전부) 실제 초상 이미지를 그리고,
  // 없으면 기존 색상 원 placeholder로 폴백(향후 초상 없는 NPC 추가 시 하위 호환). Player/Monster가
  // 전부 기본 origin(0.5,0.5, 중심 기준)으로 y를 다루는 것과 동일하게 npc.y를 중심으로 맞춰서
  // 발밑이 아닌 중심 기준 배치 관례를 그대로 따른다.
  private createNpc(npc: NpcDef) {
    const depth = DYNAMIC_DEPTH_BASE + npc.y - 1;
    let topY = npc.y - 14;
    if (npc.portraitTextureKey && this.textures.exists(npc.portraitTextureKey)) {
      const sprite = this.add.image(npc.x, npc.y, npc.portraitTextureKey).setDepth(depth);
      sprite.setScale(NPC_DISPLAY_HEIGHT / sprite.height);
      topY = npc.y - sprite.displayHeight / 2;
    } else {
      this.add.circle(npc.x, npc.y, 14, npc.color).setDepth(depth);
    }
    this.add
      .text(npc.x, topY - 10, npc.label, createTextStyle({ fontSize: "12px", color: "#ffe066" }))
      .setOrigin(0.5, 1)
      .setDepth(depth);
  }

  // 12.12단계: 순수 장식 소품 — 충돌/상호작용 없음. depth는 NPC와 동일한 Y-정렬 규칙(플레이어가
  // 소품 앞/뒤로 자연스럽게 지나다니도록 y 기준으로 계산)을 따른다.
  private createTownProp(prop: TownPropDef) {
    if (!this.textures.exists(prop.textureKey)) return;
    const image = this.add.image(prop.x, prop.y, prop.textureKey).setDepth(DYNAMIC_DEPTH_BASE + prop.y - 1);
    image.setScale(prop.displayWidth / image.width);
  }

  // 사냥터 입구(트랙 기본 필드) — 중급/고급을 다녀온 뒤에도 registry가 그 목적지 데이터로 남아있을
  // 수 있으므로, 전환 직전에 항상 defaultMapId/defaultMapSpawnPoints/defaultMapBgmKey로 되돌린다.
  private checkPortal() {
    if (this.registry.get("uiPanelOpen")) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.portalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.registry.set("mapSpawnPoints", this.registry.get("defaultMapSpawnPoints"));
      this.registry.set("mapBgmKey", this.registry.get("defaultMapBgmKey"));
      this.registry.set("currentMapId", this.registry.get("defaultMapId"));
      this.scene.start("FieldScene");
    }
  }

  // "폐허 유적" 포탈 — FieldScene.checkIntermediatePortal()과 동일한 패턴(요건 미달이면 안내만,
  // 충족+접촉 시 registry의 목적지 데이터를 복사한 뒤 FieldScene으로 전환).
  private checkAdvancedPortal() {
    if (this.registry.get("uiPanelOpen")) return;

    const dist = Phaser.Math.Distance.Between(
      this.player.sprite.x,
      this.player.sprite.y,
      ADVANCED_PORTAL_X,
      ADVANCED_PORTAL_Y
    );
    const level = (this.registry.get("level") as number) ?? 1;
    const requiredLevel = (this.registry.get("advancedFieldRequiredLevel") as number) ?? 10;
    const unlocked = level >= requiredLevel;

    if (dist > ADVANCED_PORTAL_RANGE_PX) {
      this.advancedPortalHint.setVisible(false);
    } else {
      this.advancedPortalHint
        .setText(unlocked ? "" : `아직 갈 수 없습니다 (레벨 ${requiredLevel} 필요)`)
        .setVisible(!unlocked);
    }

    if (!unlocked) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.advancedPortalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.registry.set("mapSpawnPoints", this.registry.get("advancedMapSpawnPoints"));
      this.registry.set("mapBgmKey", this.registry.get("advancedMapBgmKey"));
      this.registry.set("currentMapId", "advanced-field");
      this.scene.start("FieldScene");
    }
  }

  // "달빛나루" 포탈 — checkAdvancedPortal()과 동일한 패턴이지만 목적지가 FieldScene이 아니라
  // 별도 TownScene 계열 씬이라 registry의 사냥터 맵 데이터는 건드리지 않는다.
  private checkMoonlitPortPortal() {
    if (this.registry.get("uiPanelOpen")) return;

    const dist = Phaser.Math.Distance.Between(
      this.player.sprite.x,
      this.player.sprite.y,
      MOONLIT_PORT_PORTAL_X,
      MOONLIT_PORT_PORTAL_Y
    );
    const level = (this.registry.get("level") as number) ?? 1;
    const requiredLevel = (this.registry.get("moonlitPortRequiredLevel") as number) ?? 15;
    const unlocked = level >= requiredLevel;

    if (dist > MOONLIT_PORT_PORTAL_RANGE_PX) {
      this.moonlitPortPortalHint.setVisible(false);
    } else {
      this.moonlitPortPortalHint
        .setText(unlocked ? "" : `아직 갈 수 없습니다 (레벨 ${requiredLevel} 필요)`)
        .setVisible(!unlocked);
    }

    if (!unlocked) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.moonlitPortPortalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.scene.start("MoonlitPortTownScene");
    }
  }

  // 사거리 안의 NPC/명예의 전당 표지 중 가장 가까운 대상 하나(둘 다 있으면 더 가까운 쪽 우선)
  // bottom은 대상 아래쪽 끝의 y — F키 안내를 그 아래에 띄워 머리 위 이름표를 가리지 않게 한다.
  private findNearestInteractable(): { target: Interactable; x: number; y: number; bottom: number } | null {
    const playerX = this.player.sprite.x;
    const playerY = this.player.sprite.y;
    let nearest: { target: Interactable; x: number; y: number; bottom: number } | null = null;
    let nearestDist = INTERACT_RANGE_PX;

    for (const npc of NPCS) {
      const dist = Phaser.Math.Distance.Between(playerX, playerY, npc.x, npc.y);
      if (dist <= nearestDist) {
        nearest = { target: { kind: "npc", npc }, x: npc.x, y: npc.y, bottom: npc.y + NPC_DISPLAY_HEIGHT / 2 };
        nearestDist = dist;
      }
    }

    const hallDist = Phaser.Math.Distance.Between(
      playerX,
      playerY,
      this.hallOfFamePosition.x,
      this.hallOfFamePosition.y
    );
    if (hallDist <= nearestDist) {
      nearest = {
        target: { kind: "hallOfFame" },
        x: this.hallOfFamePosition.x,
        y: this.hallOfFamePosition.y,
        bottom: this.hallOfFamePosition.y + 20, // 표지 사각형 40px의 절반
      };
      nearestDist = hallDist;
    }

    const photoDist = Phaser.Math.Distance.Between(playerX, playerY, PHOTO_ZONE_X, PHOTO_ZONE_Y);
    if (photoDist <= nearestDist) {
      nearest = { target: { kind: "photoZone" }, x: PHOTO_ZONE_X, y: PHOTO_ZONE_Y, bottom: PHOTO_ZONE_Y + PHOTO_ZONE_HEIGHT / 2 };
      nearestDist = photoDist;
    }

    const jamobiDist = Phaser.Math.Distance.Between(playerX, playerY, JAMOBI_NPC_X, JAMOBI_NPC_Y);
    if (jamobiDist <= nearestDist) {
      nearest = {
        target: { kind: "jamobi" },
        x: JAMOBI_NPC_X,
        y: JAMOBI_NPC_Y,
        bottom: JAMOBI_NPC_Y + JAMOBI_DISPLAY_HEIGHT / 2,
      };
      nearestDist = jamobiDist;
    }

    return nearest;
  }

  private updateInteractHint() {
    if (this.registry.get("uiPanelOpen")) {
      this.interactHint.setVisible(false);
      return;
    }
    const nearest = this.findNearestInteractable();
    if (!nearest) {
      this.interactHint.setVisible(false);
      return;
    }
    this.interactHint
      .setText(INTERACT_HINT_TEXT[nearest.target.kind])
      .setPosition(nearest.x, nearest.bottom + INTERACT_HINT_GAP)
      .setVisible(true);
  }

  private handleInteract() {
    if (this.registry.get("uiPanelOpen")) return;
    const nearest = this.findNearestInteractable();
    if (!nearest) return;

    if (nearest.target.kind === "photoZone") {
      this.game.events.emit("photo-zone-opened");
      return;
    }

    if (nearest.target.kind === "hallOfFame") {
      this.game.events.emit("hall-of-fame-opened");
      return;
    }

    if (nearest.target.kind === "jamobi") {
      this.openJamobiGreeting();
      return;
    }

    const npc = nearest.target.npc;
    // 23단계: 방물장수는 대사 대신 꾸미기 상점이 열린다(CosmeticShopPanel).
    if (npc.npcId === PEDDLER_NPC_ID) {
      this.game.events.emit("cosmetic-shop-opened");
      return;
    }
    let lines = npc.dialogue;
    if (npc.npcId === TEACHER_NPC_ID) {
      // 22단계: 관리자(UX 판단, 실제 권한은 서버가 검증)에겐 문제 관리 창, 학생에겐 복습 안내 대사.
      if (this.registry.get("isAdmin")) {
        this.game.events.emit("question-manager-opened");
        return;
      }
      lines = [...npc.dialogue, teacherReviewLine((this.registry.get("dueReviewCount") as number | undefined) ?? 0)];
    }
    const payload: NpcDialoguePayload = {
      label: npc.label,
      color: npc.color,
      lines,
      playerAppearance: this.playerAppearance,
      playerOutfitTier: this.playerOutfitTier,
      portraitSrc: npc.portraitTextureKey ? `/assets/npcs/${npc.portraitTextureKey}.png` : undefined,
      npcId: npc.npcId,
    };
    this.game.events.emit("npc-dialogue-opened", payload);
  }

  // 12.14단계: 상시 마을 NPC 자모비의 랜덤 인사말 — F키 재상호작용마다도 매번 새로 뽑고,
  // 세션 첫 마을 진입 시 자동으로도 한 번 호출된다(create() 참고). 18단계: npcId는
  // "jamobi_greeting"으로 고정 — 어떤 인사말이 뽑히든 같은 npcId 아래 lineIndex로 음성을
  // 찾으므로, JAMOBI_GREETINGS 배열 순서가 npcVoiceCatalog.ts의 순서와 반드시 일치해야 한다.
  private openJamobiGreeting() {
    const lineIndex = Math.floor(Math.random() * JAMOBI_GREETINGS.length);
    const payload: NpcDialoguePayload = {
      label: "자모비",
      lines: [JAMOBI_GREETINGS[lineIndex]],
      playerAppearance: this.playerAppearance,
      playerOutfitTier: this.playerOutfitTier,
      portraitSrc: `/assets/npcs/${JAMOBI_IDLE_KEY}.png`,
      npcId: "jamobi_greeting",
      voiceLineOffset: lineIndex,
    };
    this.game.events.emit("npc-dialogue-opened", payload);
  }

  // 11단계(자모비 복장 선물): 등장 애니메이션 재생 → idle 전환 → 선물 대사 자동 오픈까지
  // TutorialScene의 온보딩 자모비와 동일한 흐름이지만, 여기서는 대사가 끝나면 스프라이트를
  // destroy하는 1회성 이벤트라는 점이 다르다(상시 존재하는 가이드가 아님).
  private startOutfitGiftEvent(tier: number) {
    this.registry.set("uiPanelOpen", true);

    this.giftJamobiSprite = this.add
      .sprite(OUTFIT_GIFT_X, OUTFIT_GIFT_Y, JAMOBI_SPRITESHEET_KEY, 0)
      .setDepth(DYNAMIC_DEPTH_BASE + OUTFIT_GIFT_Y + 10);
    this.giftJamobiSprite.setScale(JAMOBI_DISPLAY_HEIGHT / this.giftJamobiSprite.frame.height);

    this.giftJamobiLabel = this.add
      .text(
        OUTFIT_GIFT_X,
        OUTFIT_GIFT_Y - JAMOBI_DISPLAY_HEIGHT / 2 - 14,
        "자모비",
        createTextStyle({ fontSize: "12px", color: "#7dd3fc" })
      )
      .setOrigin(0.5)
      .setDepth(DYNAMIC_DEPTH_BASE + OUTFIT_GIFT_Y + 10);

    if (!this.anims.exists(JAMOBI_ANIM_KEY)) {
      this.anims.create({
        key: JAMOBI_ANIM_KEY,
        frames: this.anims.generateFrameNumbers(JAMOBI_SPRITESHEET_KEY, { start: 0, end: JAMOBI_FRAME_COUNT - 1 }),
        frameRate: JAMOBI_FPS,
        repeat: 0,
      });
    }

    this.giftJamobiSprite.play(JAMOBI_ANIM_KEY);
    this.giftJamobiSprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      if (!this.giftJamobiSprite) return;
      this.giftJamobiSprite.setTexture(JAMOBI_IDLE_KEY);
      this.giftJamobiSprite.setScale(JAMOBI_DISPLAY_HEIGHT / this.giftJamobiSprite.frame.height);
      this.openOutfitGiftDialogue(tier);
    });
  }

  // 18단계: 첫 줄에 닉네임이 런타임 삽입돼 유저마다 텍스트가 달라지므로 npcId를 지정하지
  // 않는다(미리 녹음해둘 수 있는 고정 텍스트가 아님 — npcVoiceCatalog.ts에서도 의도적으로 제외).
  private openOutfitGiftDialogue(tier: number) {
    const nickname = (this.registry.get("characterNickname") as string | undefined) ?? "탐험가";
    const characterId = this.registry.get("characterId") as string | undefined;
    if (!characterId) return; // 방어적 가드 — 정상 흐름이면 항상 채워져 있음

    const payload: NpcDialoguePayload = {
      label: "자모비",
      lines: [
        `${nickname}! 몰라보게 늠름해졌구나.`,
        "그동안 애쓴 걸 다 지켜봤어 — 이 옷을 선물로 줄게!",
      ],
      playerAppearance: this.playerAppearance,
      playerOutfitTier: this.playerOutfitTier,
      portraitSrc: `/assets/npcs/${JAMOBI_IDLE_KEY}.png`,
      outfitGift: { characterId, tier },
    };
    this.game.events.emit("npc-dialogue-opened", payload);
  }

  // /play/page.tsx가 claim-outfit-gift API 성공 후 쏘는 이벤트 — 실제 스프라이트 교체(반짝임
  // 포함)는 Player.applyOutfitTier()가 전부 담당하고, 여기서는 이벤트용 임시 자모비만 치운다.
  private handleOutfitGiftClaimed = (payload: { tier: number }) => {
    this.playerOutfitTier = payload.tier;
    this.player.applyOutfitTier(payload.tier);
    this.giftJamobiSprite?.destroy();
    this.giftJamobiSprite = null;
    this.giftJamobiLabel?.destroy();
    this.giftJamobiLabel = null;
  };
}
