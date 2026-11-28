import Phaser from "phaser";
import {
  Player,
  preloadPlayerTextures,
  readCharacterAppearanceFromRegistry,
  readOutfitTierFromRegistry,
} from "../entities/Player";
import { GAME_HEIGHT, GAME_WIDTH } from "../constants";
import { setupWorldCamera, applyCrispFilter } from "../camera";
import { cameraView, ensureHudRunning, type HudSnapshot, type HudSource } from "../hud";
import { playBgm } from "@/lib/bgm";
import type { CharacterAppearance } from "@/types/character";
import type { NpcDialoguePayload } from "@/types/dialogue";
import { createTextStyle } from "../textStyle";

// 7단계 온보딩 — 신규 유저만 컷신 직후 여기로 진입(/play/page.tsx가 scene.start로 전환).
// 별도 타일셋을 새로 만들지 않고 TownScene의 잔디 타일(index 0)만 재사용한 단순 맵.
const TILESET_KEY = "town_tiles";
const TILE_SIZE = 32;
const MAP_COLS = GAME_WIDTH / TILE_SIZE;
const MAP_ROWS = Math.ceil(GAME_HEIGHT / TILE_SIZE);
const TILE_GRASS = 0;

function buildTutorialMapData(): number[][] {
  return Array.from({ length: MAP_ROWS }, () => Array.from({ length: MAP_COLS }, () => TILE_GRASS));
}

const PLAYER_SPAWN_X = GAME_WIDTH / 2;
const PLAYER_SPAWN_Y = GAME_HEIGHT - 150;

const GUIDE_X = GAME_WIDTH / 2;
const GUIDE_Y = 260;

const PORTAL_X = GAME_WIDTH / 2;
const PORTAL_Y = 90;
const PORTAL_WIDTH = 140;
const PORTAL_HEIGHT = 60;

const DYNAMIC_DEPTH_BASE = 10;
const INTERACT_RANGE_PX = 70;

// 자모비 스프라이트시트 — scripts/ingestNpcAssets.ts가 생성하는
// public/assets/npcs/jamobi_intro_spritesheet.json과 반드시 일치해야 한다(재인제스트 시 함께 갱신).
const JAMOBI_SPRITESHEET_KEY = "jamobi_intro_spritesheet";
const JAMOBI_IDLE_KEY = "jamobi_idle";
const JAMOBI_FRAME_WIDTH = 128;
const JAMOBI_FRAME_HEIGHT = 128;
const JAMOBI_FRAME_COUNT = 15;
const JAMOBI_FPS = 10;
const JAMOBI_ANIM_KEY = "jamobi-intro";
const JAMOBI_DISPLAY_HEIGHT = 72;

// 온보딩 대사(CLAUDE.md "온보딩 흐름" 참고) — 세계관 소개(worldbuilding.md 요약) →
// 조작법 안내 → 진행 방식 안내(전투/자모) 순. 등장 애니메이션이 끝난 직후 한 번 자동으로
// 전체가 재생되고, 이후엔 F로 다시 열어서 같은 순서로 재확인할 수 있다.
const GUIDE_MESSAGES = [
  "안녕! 나는 자모비, 흩어진 자모 조각들이 뭉쳐 태어났어.",
  "오래전 먹물 불가사리가 사람들의 말을 삼켜버려서, 세상 곳곳에 말문이 막히는 '백지화 현상'이 퍼지고 있어.",
  "그런데 네 눈동자 속에서 '훈민의 눈'이 깨어났어 — 몬스터 몸에 새겨진 자모음을 알아볼 수 있는 특별한 힘이야.",
  "방향키/WASD로 자유롭게 움직일 수 있어요.",
  "F 키로 몬스터나 마을 사람들과 상호작용할 수 있어요. (몬스터는 '싸우기', NPC는 '이야기하기')",
  "전투에서는 정답을 맞히면 공격, 제한시간의 절반 안에 맞히면 크리티컬이 터져요.",
  "몬스터를 물리치면 몸에 새겨진 자모를 얻을 수 있어. 자모를 모아 J 키를 누르면 자모 패널에서 잃어버린 단어를 완성할 수 있어!",
  "이제 위쪽 포탈로 첫마을에 가볼까요?",
];

export class TutorialScene extends Phaser.Scene implements HudSource {
  private player!: Player;
  private jamobiSprite!: Phaser.GameObjects.Sprite;
  private interactHint!: Phaser.GameObjects.Text;
  private portalZone!: Phaser.GameObjects.Rectangle;
  private playerAppearance!: CharacterAppearance;

  constructor() {
    super("TutorialScene");
  }

  preload() {
    const appearance = readCharacterAppearanceFromRegistry(this);
    preloadPlayerTextures(this, appearance.gender, appearance.hairStyle, appearance.eyeShape);
    if (!this.textures.exists(TILESET_KEY)) {
      this.load.image(TILESET_KEY, `/assets/tilesets/town/${TILESET_KEY}.png`);
    }
    if (!this.textures.exists(JAMOBI_SPRITESHEET_KEY)) {
      this.load.spritesheet(JAMOBI_SPRITESHEET_KEY, "/assets/npcs/jamobi_intro_spritesheet.png", {
        frameWidth: JAMOBI_FRAME_WIDTH,
        frameHeight: JAMOBI_FRAME_HEIGHT,
      });
    }
    if (!this.textures.exists(JAMOBI_IDLE_KEY)) {
      this.load.image(JAMOBI_IDLE_KEY, "/assets/npcs/jamobi_idle.png");
    }
  }

  create() {
    applyCrispFilter(this, TILESET_KEY);
    const map = this.make.tilemap({ data: buildTutorialMapData(), tileWidth: TILE_SIZE, tileHeight: TILE_SIZE });
    const tileset = map.addTilesetImage(TILESET_KEY, TILESET_KEY, TILE_SIZE, TILE_SIZE, 0, 0);
    if (tileset) map.createLayer(0, tileset, 0, 0);

    this.physics.world.setBounds(0, 0, GAME_WIDTH, GAME_HEIGHT);

    const appearance = readCharacterAppearanceFromRegistry(this);
    this.playerAppearance = appearance;
    this.player = new Player(this, PLAYER_SPAWN_X, PLAYER_SPAWN_Y, appearance, readOutfitTierFromRegistry(this));
    setupWorldCamera(this, this.player.sprite, GAME_WIDTH, GAME_HEIGHT);
    ensureHudRunning(this);

    this.jamobiSprite = this.add
      .sprite(GUIDE_X, GUIDE_Y, JAMOBI_SPRITESHEET_KEY, 0)
      .setDepth(DYNAMIC_DEPTH_BASE + GUIDE_Y - 1);
    this.applyJamobiDisplayScale();

    this.add
      .text(
        GUIDE_X,
        GUIDE_Y - JAMOBI_DISPLAY_HEIGHT / 2 - 14,
        "자모비",
        createTextStyle({ fontSize: "12px", color: "#7dd3fc" })
      )
      .setOrigin(0.5)
      .setDepth(DYNAMIC_DEPTH_BASE + GUIDE_Y - 1);

    if (!this.anims.exists(JAMOBI_ANIM_KEY)) {
      this.anims.create({
        key: JAMOBI_ANIM_KEY,
        frames: this.anims.generateFrameNumbers(JAMOBI_SPRITESHEET_KEY, { start: 0, end: JAMOBI_FRAME_COUNT - 1 }),
        frameRate: JAMOBI_FPS,
        repeat: 0,
      });
    }

    this.portalZone = this.add
      .rectangle(PORTAL_X, PORTAL_Y, PORTAL_WIDTH, PORTAL_HEIGHT, 0x60a5fa, 0.25)
      .setStrokeStyle(2, 0x60a5fa, 0.8)
      .setDepth(1);
    this.add
      .text(
        PORTAL_X,
        PORTAL_Y - PORTAL_HEIGHT / 2 - 12,
        "첫마을로",
        createTextStyle({ fontSize: "12px", color: "#ffe066" })
      )
      .setOrigin(0.5, 1)
      .setDepth(1);

    // 화면 고정 안내 문구는 HudScene이 그린다(getHudSnapshot 참고).
    // F키 안내는 자모비 발밑 아래 — 머리 위 이름표를 가리지 않게.
    this.interactHint = this.add
      .text(
        GUIDE_X,
        GUIDE_Y + JAMOBI_DISPLAY_HEIGHT / 2 + 6,
        "F: 이야기하기",
        createTextStyle({ fontSize: "12px", color: "#ffe066", stroke: "#000000", strokeThickness: 3 })
      )
      .setOrigin(0.5, 0)
      .setDepth(1000)
      .setVisible(false);

    this.input.keyboard!.on("keydown-F", this.handleInteract, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard!.off("keydown-F", this.handleInteract, this);
    });

    playBgm("town_common");
    this.playIntroSequence();
  }

  update() {
    this.player.update();
    this.player.sprite.setDepth(DYNAMIC_DEPTH_BASE + this.player.sprite.y);
    this.updateInteractHint();
    this.checkPortal();
  }

  getHudSnapshot(): HudSnapshot | null {
    if (!this.player) return null;
    return {
      title: "튜토리얼",
      hint: "방향키/WASD로 이동 · F: 자모비와 대화 · 위쪽 포탈로 첫마을",
      groundColor: 0x3f7a35,
      worldWidth: GAME_WIDTH,
      worldHeight: GAME_HEIGHT,
      player: { x: this.player.sprite.x, y: this.player.sprite.y },
      view: cameraView(this),
      markers: [
        { kind: "npc", x: GUIDE_X, y: GUIDE_Y },
        { kind: "portal", x: PORTAL_X, y: PORTAL_Y, width: PORTAL_WIDTH, height: PORTAL_HEIGHT },
      ],
      banner: null,
    };
  }

  // 자모비 스프라이트의 원본 텍스처 프레임 크기가 무엇이든(스프라이트시트 128px든, 정지
  // 이미지의 실제 픽셀 크기든) 항상 같은 화면 높이로 보이도록 매번 다시 스케일을 계산한다.
  private applyJamobiDisplayScale() {
    this.jamobiSprite.setScale(JAMOBI_DISPLAY_HEIGHT / this.jamobiSprite.frame.height);
  }

  // 씬 진입 시 1회: "뿅" 등장 애니메이션 재생 → 끝나면 idle 이미지로 전환 → 온보딩 대화 자동 시작.
  // 애니메이션+최초 대화가 끝나기 전까지는 uiPanelOpen으로 필드 이동을 막아 연출에 집중시킨다.
  private playIntroSequence() {
    this.registry.set("uiPanelOpen", true);
    this.jamobiSprite.play(JAMOBI_ANIM_KEY);
    this.jamobiSprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      this.jamobiSprite.setTexture(JAMOBI_IDLE_KEY);
      this.applyJamobiDisplayScale();
      // 12.14단계: 이 세계관 설명이 곧 "최초 로그인" 인사를 겸하므로, 튜토리얼 종료 후 처음
      // 들어가는 첫마을(TownScene)에서 자모비가 랜덤 인사말을 또 자동으로 띄우지 않도록
      // 여기서 먼저 세션 플래그를 세팅해둔다(PhaserGame.tsx가 false로 초기화, TownScene.create()
      // 참고).
      this.registry.set("jamobiSessionGreeted", true);
      this.openDialogue();
    });
  }

  private openDialogue() {
    const payload: NpcDialoguePayload = {
      label: "자모비",
      lines: GUIDE_MESSAGES,
      playerAppearance: this.playerAppearance,
      portraitSrc: `/assets/npcs/${JAMOBI_IDLE_KEY}.png`,
      npcId: "jamobi_tutorial",
    };
    this.game.events.emit("npc-dialogue-opened", payload);
  }

  private updateInteractHint() {
    if (this.registry.get("uiPanelOpen")) {
      this.interactHint.setVisible(false);
      return;
    }
    const dist = Phaser.Math.Distance.Between(this.player.sprite.x, this.player.sprite.y, GUIDE_X, GUIDE_Y);
    this.interactHint.setVisible(dist <= INTERACT_RANGE_PX);
  }

  // 최초 자동 재생 이후에는 F로 같은 온보딩 대화를 처음부터 다시 볼 수 있다(애니메이션은
  // 재생하지 않고 이미 idle 상태인 자모비 그대로 — 요구사항: 등장 연출은 1회성).
  private handleInteract() {
    if (this.registry.get("uiPanelOpen")) return;
    const dist = Phaser.Math.Distance.Between(this.player.sprite.x, this.player.sprite.y, GUIDE_X, GUIDE_Y);
    if (dist > INTERACT_RANGE_PX) return;
    this.openDialogue();
  }

  private checkPortal() {
    if (this.registry.get("uiPanelOpen")) return;
    const playerBounds = this.player.sprite.getBounds();
    const portalBounds = this.portalZone.getBounds();
    if (Phaser.Geom.Intersects.RectangleToRectangle(playerBounds, portalBounds)) {
      this.scene.start("TownScene");
    }
  }
}
