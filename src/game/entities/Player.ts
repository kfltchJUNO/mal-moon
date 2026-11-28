import Phaser from "phaser";
import { EQUIPMENT_RARITY_COLORS, type EquipmentRarity } from "@/types/equipment";
import { playFootstep } from "@/lib/sfx";
import type { Gender, HairStyle, EyeShape, CharacterAppearance } from "@/types/character";
import { allCharacterTextureKeysFor, resolveCharacterTextureKey } from "@/lib/characterLayers";
import { setImageGlow } from "../glow";
import { COSMETICS, findCosmetic, type EquippedCosmetics } from "@/lib/cosmetics";

const DEFAULT_APPEARANCE: CharacterAppearance = {
  gender: "male",
  hairStyle: "style1",
  eyeShape: "style1",
  skinTone: 0,
  hairColor: "#ffffff",
};

const SPEED = 160;

// 칭호 글로우 세기 — "은은한" 느낌을 위해 낮게(0~10 스케일 기준)
const TITLE_GLOW_STRENGTH = 2;

// 발걸음 간격(0.3~0.4초, 매번 살짝 랜덤해서 기계적인 느낌을 줄임)
const FOOTSTEP_INTERVAL_MIN_MS = 300;
const FOOTSTEP_INTERVAL_MAX_MS = 400;

// 발밑 그림자 — 잔디 등 배경 타일과 캐릭터가 밝기/색이 비슷해 묻혀 보이는 문제 보완.
// glow(postFX.addGlow)도 검토했으나 그 슬롯은 이미 칭호 등급 글로우가 fx.clear()로
// 통째로 관리하고 있어 상시 발광과 공존시키려면 훨씬 복잡해짐 — 타일 배경과의 대비 목적엔
// 그림자가 더 직관적이고 WebGL/Canvas 렌더러 양쪽에서 동일하게 동작해서 이쪽을 채택.
const SHADOW_ALPHA = 0.32;
// 타일 레이어(기본 depth 0)보다는 위, 모든 동적 오브젝트(FieldScene/TownScene/TutorialScene의
// DYNAMIC_DEPTH_BASE=10 이상)보다는 아래 — 그림자가 다른 캐릭터/몬스터를 덮지 않도록 고정값 사용.
const SHADOW_DEPTH = 5;

// registry.set('characterGender'/'characterHairStyle'/'characterEyeShape'/'characterSkinTone'/
// 'characterHairColor', ...)는 PhaserGame.tsx가 /play 페이지에서 불러온 활성 캐릭터 문서를 그대로
// 흘려보낸다. 값이 없으면(구형 문서/레지스트리 미설정) 기본값으로 폴백. skinTone/hairColor는
// 17단계(레이어링 시스템 완전 폐기) 이후 렌더링에는 더 이상 쓰이지 않지만(프리셋별 완성형
// 이미지가 이미 고정된 피부색/머리색으로 그려져 있음), CharacterAppearance 타입 자체는 그대로
// 유지해서 이 함수의 반환 형태가 안 바뀌게 한다.
export function readCharacterAppearanceFromRegistry(scene: Phaser.Scene): CharacterAppearance {
  const gender = (scene.registry.get("characterGender") as Gender | undefined) ?? "male";
  const hairStyle = (scene.registry.get("characterHairStyle") as HairStyle | undefined) ?? "style1";
  const eyeShape = (scene.registry.get("characterEyeShape") as EyeShape | undefined) ?? "style1";
  const skinTone = (scene.registry.get("characterSkinTone") as number | undefined) ?? 0;
  const hairColor = (scene.registry.get("characterHairColor") as string | undefined) ?? "#ffffff";
  return { gender, hairStyle, eyeShape, skinTone, hairColor };
}

// outfitTier는 CharacterAppearance(생성 화면에서 고르는 값)에 속하지 않고 서버가 레벨업으로
// 지급하는 값이라 별도 registry 키('characterOutfitTier')로 읽는다.
export function readOutfitTierFromRegistry(scene: Phaser.Scene): number {
  return (scene.registry.get("characterOutfitTier") as number | undefined) ?? 1;
}

// TownScene/FieldScene/TutorialScene/BattleScene의 preload()가 캐릭터 텍스처를 미리 로드하기
// 위해 공용으로 뺐다 — 세 티어(1/2/3)를 전부 미리 로드해서, 자모비 레벨업 복장 선물 이벤트로
// 세션 도중 티어가 바뀔 때 별도 비동기 로드 없이 즉시 setTexture()로 교체할 수 있게 한다.
export function preloadPlayerTextures(
  scene: Phaser.Scene,
  gender: Gender,
  hairStyle: HairStyle,
  eyeShape: EyeShape
) {
  for (const key of allCharacterTextureKeysFor(gender, hairStyle, eyeShape)) {
    if (!scene.textures.exists(key)) {
      scene.load.image(key, `/assets/characters/${key}.png`);
    }
  }
  // 23단계: 펫 그림(작은 기존 자산 3장)도 미리 — 상점에서 산 즉시 어느 씬에서든 바로 보이도록.
  for (const cosmetic of COSMETICS) {
    if (cosmetic.textureKey && cosmetic.textureUrl && !scene.textures.exists(cosmetic.textureKey)) {
      scene.load.image(cosmetic.textureKey, cosmetic.textureUrl);
    }
  }
}

// 23단계(꾸미기 아이템): 펫은 플레이어 옆을 살짝 늦게 따라오며 위아래로 둥실거리고, 오라는 발밑에
// 납작한 타원 빛으로 깔린다. 캐릭터 그림과 위치를 맞출 필요가 없는 것만 다룬다(cosmetics.ts 참고).
const PET_DISPLAY_HEIGHT = 22;
const PET_OFFSET_X = -26;
const PET_OFFSET_Y = 8;
const PET_FOLLOW_LERP = 0.12;
const PET_BOB_AMPLITUDE = 2;
// 씬들의 Y-정렬 기준선(DYNAMIC_DEPTH_BASE)과 같은 값 — 펫도 y 기준으로 앞뒤가 정해진다.
const PET_DEPTH_BASE = 10;
const AURA_TEXTURE_SIZE = 96;
const AURA_DISPLAY_WIDTH = 58;
const AURA_DISPLAY_HEIGHT = 26;

function ensureAuraTexture(scene: Phaser.Scene, key: string, color: number) {
  if (scene.textures.exists(key)) return;
  const canvas = scene.textures.createCanvas(key, AURA_TEXTURE_SIZE, AURA_TEXTURE_SIZE);
  if (!canvas) return;
  const ctx = canvas.getContext();
  const half = AURA_TEXTURE_SIZE / 2;
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(0, `rgba(${r},${g},${b},0.75)`);
  gradient.addColorStop(0.6, `rgba(${r},${g},${b},0.3)`);
  gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, AURA_TEXTURE_SIZE, AURA_TEXTURE_SIZE);
  canvas.refresh();
}

// 필드에서의 시각적 높이. 원본은 세로로 긴 전신 이미지라 높이 기준으로 스케일해야
// 기존 32px 사각형 placeholder와 비슷한 존재감을 유지한다.
const DISPLAY_HEIGHT = 40;

export interface PlayerStats {
  attack: number;
  defense: number;
  maxHp: number;
}

export class Player {
  scene: Phaser.Scene;
  sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
  private shadow: Phaser.GameObjects.Ellipse;

  // 11단계(자모비 복장 선물): applyOutfitTier()가 바디 텍스처를 바꿔야 해서 appearance/outfitTier/
  // 현재 칭호 등급을 인스턴스에 보관한다.
  private appearance: CharacterAppearance;
  private outfitTier: number;
  private currentTitleRarity: EquipmentRarity | null = null;

  private keyUp: Phaser.Input.Keyboard.Key;
  private keyDown: Phaser.Input.Keyboard.Key;
  private keyLeft: Phaser.Input.Keyboard.Key;
  private keyRight: Phaser.Input.Keyboard.Key;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys;
  private footstepDueAt = 0;
  private pet: Phaser.GameObjects.Image | null = null;
  private aura: Phaser.GameObjects.Image | null = null;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    appearance: CharacterAppearance = DEFAULT_APPEARANCE,
    outfitTier: number = 1
  ) {
    const { gender, hairStyle, eyeShape } = appearance;
    this.scene = scene;
    this.appearance = appearance;
    this.outfitTier = outfitTier;
    const textureKey = resolveCharacterTextureKey(gender, hairStyle, eyeShape, outfitTier);

    if (scene.textures.exists(textureKey)) {
      const image = scene.add.image(x, y, textureKey);
      image.setScale(DISPLAY_HEIGHT / image.height);
      this.sprite = image;
    } else {
      this.sprite = scene.add.rectangle(x, y, 32, 32, 0x4da6ff);
    }

    scene.physics.add.existing(this.sprite);
    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.setCollideWorldBounds(true);

    this.shadow = scene.add
      .ellipse(x, y, this.sprite.displayWidth * 0.7, this.sprite.displayHeight * 0.22, 0x000000, SHADOW_ALPHA)
      .setDepth(SHADOW_DEPTH);
    this.syncShadowPosition();

    const keyboard = scene.input.keyboard!;
    this.cursors = keyboard.createCursorKeys();
    this.keyUp = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
    this.keyDown = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    this.keyLeft = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyRight = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    // 칭호(title) 장착 상태는 React(/play page.tsx)가 registry.set('equippedTitleRarity', ...)로
    // 흘려보낸다 — Phaser DataManager의 changedata 이벤트로 반응해서 전투 중 장비 교체에도 즉시 반영.
    scene.registry.events.on("changedata-equippedTitleRarity", this.handleTitleRarityChange, this);
    this.currentTitleRarity = (scene.registry.get("equippedTitleRarity") as EquipmentRarity | null) ?? null;
    this.applyTitleGlow(this.currentTitleRarity);

    // 23단계(꾸미기 아이템): 처음 값이 들어올 때는 setdata, 이후 바뀔 때는 changedata 이벤트가 온다.
    scene.registry.events.on("setdata", this.handleRegistrySet, this);
    scene.registry.events.on("changedata-equippedCosmetics", this.handleCosmeticsChange, this);
    this.applyCosmetics(scene.registry.get("equippedCosmetics") as EquippedCosmetics | undefined);

    // registry는 게임 전체 공용이라, 씬이 끝날 때 구독을 풀지 않으면 사라진 Player의 핸들러가 계속 불린다.
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.registry.events.off("changedata-equippedTitleRarity", this.handleTitleRarityChange, this);
      scene.registry.events.off("setdata", this.handleRegistrySet, this);
      scene.registry.events.off("changedata-equippedCosmetics", this.handleCosmeticsChange, this);
    });
  }

  private handleTitleRarityChange = (_parent: unknown, value: EquipmentRarity | null) => {
    this.currentTitleRarity = value;
    this.applyTitleGlow(value);
  };

  private handleRegistrySet = (_parent: unknown, key: string, value: unknown) => {
    if (key === "equippedCosmetics") this.applyCosmetics(value as EquippedCosmetics);
  };

  private handleCosmeticsChange = (_parent: unknown, value: EquippedCosmetics) => {
    this.applyCosmetics(value);
  };

  private applyCosmetics(equipped: EquippedCosmetics | undefined) {
    const scene = this.scene;
    this.aura?.destroy();
    this.aura = null;
    const auraDef = equipped?.aura ? findCosmetic(equipped.aura) : undefined;
    if (auraDef?.color !== undefined) {
      const key = `cosmetic_aura_${auraDef.id}`;
      ensureAuraTexture(scene, key, auraDef.color);
      if (scene.textures.exists(key)) {
        this.aura = scene.add.image(0, 0, key).setDisplaySize(AURA_DISPLAY_WIDTH, AURA_DISPLAY_HEIGHT).setDepth(SHADOW_DEPTH + 0.5);
      }
    }

    const petDef = equipped?.pet ? findCosmetic(equipped.pet) : undefined;
    const petKey = petDef?.textureKey;
    if (this.pet && (!petKey || this.pet.texture.key !== petKey)) {
      this.pet.destroy();
      this.pet = null;
    }
    if (petKey && !this.pet && scene.textures.exists(petKey)) {
      this.pet = scene.add.image(this.sprite.x + PET_OFFSET_X, this.sprite.y + PET_OFFSET_Y, petKey);
      this.pet.setScale(PET_DISPLAY_HEIGHT / this.pet.height);
    }
    this.syncCosmetics();
  }

  // 오라는 발밑에 고정, 펫은 매 프레임 목표 위치로 조금씩 다가가며 둥실거린다.
  private syncCosmetics() {
    const footY = this.sprite.y + this.sprite.displayHeight / 2 - 4;
    this.aura?.setPosition(this.sprite.x, footY);
    if (this.pet) {
      const targetX = this.sprite.x + PET_OFFSET_X;
      const targetY = this.sprite.y + PET_OFFSET_Y;
      const nextX = this.pet.x + (targetX - this.pet.x) * PET_FOLLOW_LERP;
      const bob = Math.sin(this.scene.time.now / 260) * PET_BOB_AMPLITUDE;
      const baseY = this.pet.getData("baseY") as number | undefined;
      const nextBaseY = (baseY ?? targetY) + (targetY - (baseY ?? targetY)) * PET_FOLLOW_LERP;
      if (Math.abs(targetX - this.pet.x) > 0.5) this.pet.setFlipX(targetX < this.pet.x);
      this.pet.setData("baseY", nextBaseY).setPosition(nextX, nextBaseY + bob).setDepth(PET_DEPTH_BASE + nextBaseY);
    }
  }

  // 11단계(자모비 복장 선물): 대사 종료 후 서버가 확정한 새 티어로 바디 텍스처를 교체한다.
  // 17단계(레이어링 시스템 완전 폐기) 이후로는 완성형 이미지 하나만 바꿔 끼우면 끝이라 —
  // 예전처럼 눈/헤어 레이어를 지우고 새 bodyDisplayWidth 기준으로 다시 그리는 과정이 필요 없다.
  applyOutfitTier(newTier: number) {
    if (!(this.sprite instanceof Phaser.GameObjects.Image)) return;
    const newKey = resolveCharacterTextureKey(
      this.appearance.gender,
      this.appearance.hairStyle,
      this.appearance.eyeShape,
      newTier
    );
    if (!this.scene.textures.exists(newKey)) return;

    this.outfitTier = newTier;
    this.sprite.setTexture(newKey);
    this.sprite.setScale(DISPLAY_HEIGHT / this.sprite.height);

    this.playOutfitSparkle();
  }

  private static readonly SPARKLE_TEXTURE_KEY = "player_outfit_sparkle";

  // 곱연산 틴트(setTint)와 무관하게 별도 파티클 텍스처를 한 번만 생성해두고 재사용 — BattleScene의
  // spawnHitSparkle과 동일한 패턴(흰 원 하나 + emitter tint로 색 입히기).
  private playOutfitSparkle() {
    const scene = this.scene;
    if (!scene.textures.exists(Player.SPARKLE_TEXTURE_KEY)) {
      const g = scene.add.graphics();
      g.fillStyle(0xffffff, 1);
      g.fillCircle(4, 4, 4);
      g.generateTexture(Player.SPARKLE_TEXTURE_KEY, 8, 8);
      g.destroy();
    }
    const emitter = scene.add
      .particles(this.sprite.x, this.sprite.y, Player.SPARKLE_TEXTURE_KEY, {
        lifespan: 600,
        speed: { min: 40, max: 150 },
        scale: { start: 1.1, end: 0 },
        alpha: { start: 1, end: 0 },
        tint: [0xffe066, 0xfff3c4, 0xffffff],
        emitting: false,
      })
      .setDepth(this.sprite.depth + 1);
    emitter.explode(28);
    scene.time.delayedCall(650, () => emitter.destroy());
  }

  // 그림자를 캐릭터 발밑(스프라이트 세로 중심에서 아래쪽 절반 언저리)에 맞춘다 — 이미지
  // 하단에 약간의 여백이 있어 정확히 바닥이 아니라 살짝 안쪽으로 당김.
  private syncShadowPosition() {
    this.shadow.setPosition(this.sprite.x, this.sprite.y + this.sprite.displayHeight / 2 - 4);
  }

  // 칭호 등급 빛 — WebGL 전용(Canvas 렌더러거나 사각형 placeholder면 조용히 건너뜀, glow.ts 참고).
  private applyTitleGlow(rarity: EquipmentRarity | null) {
    if (!(this.sprite instanceof Phaser.GameObjects.Image)) return;
    setImageGlow(this.sprite, rarity ? EQUIPMENT_RARITY_COLORS[rarity] : null, TITLE_GLOW_STRENGTH);
  }

  update() {
    this.syncShadowPosition();
    this.syncCosmetics();

    const body = this.sprite.body as Phaser.Physics.Arcade.Body;

    // I/E/T/K 패널이 열려 있는 동안은 필드 이동 입력을 무시한다
    if (this.scene.registry.get("uiPanelOpen")) {
      body.setVelocity(0, 0);
      return;
    }

    let vx = 0;
    let vy = 0;

    if (this.cursors.left.isDown || this.keyLeft.isDown) vx = -SPEED;
    else if (this.cursors.right.isDown || this.keyRight.isDown) vx = SPEED;

    if (this.cursors.up.isDown || this.keyUp.isDown) vy = -SPEED;
    else if (this.cursors.down.isDown || this.keyDown.isDown) vy = SPEED;

    // 45도 쿼터뷰 탑다운 — 8방향 평면 이동(중력 없음). vx/vy를 그대로 더하면 대각선 이동이
    // SPEED*√2로 더 빨라지므로, 대각선일 때만 정규화해서 모든 방향의 체감 속도를 동일하게 맞춘다.
    if (vx !== 0 && vy !== 0) {
      const normalized = new Phaser.Math.Vector2(vx, vy).normalize().scale(SPEED);
      vx = normalized.x;
      vy = normalized.y;
    }

    body.setVelocity(vx, vy);

    if (vx !== 0 || vy !== 0) {
      const now = this.scene.time.now;
      if (now >= this.footstepDueAt) {
        playFootstep();
        this.footstepDueAt = now + Phaser.Math.Between(FOOTSTEP_INTERVAL_MIN_MS, FOOTSTEP_INTERVAL_MAX_MS);
      }
    }
  }

  // 전투 패배 후 스폰 지점 복귀 등, 속도 없이 즉시 위치를 옮길 때 사용
  teleport(x: number, y: number) {
    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    body.reset(x, y);
    // 펫이 멀리서 날아오지 않게 같이 옮긴다.
    if (this.pet) {
      this.pet.setPosition(x + PET_OFFSET_X, y + PET_OFFSET_Y).setData("baseY", y + PET_OFFSET_Y);
    }
  }
}
