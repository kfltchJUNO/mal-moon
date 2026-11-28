import Phaser from "phaser";
import { auth } from "@/lib/firebase";
import { postWithAuth } from "@/lib/apiClient";
import { spawnIndexFromMonsterId } from "@/lib/spawnRules";
import { BattleManager } from "../managers/BattleManager";
import { NAMED_MONSTER_GLOW_COLOR, type MonsterConfig } from "../entities/Monster";
import type { PlayerStats } from "../entities/Player";
import { getContentType, CONTENT_TYPE_PROMPT_LABELS, type VocabItem } from "@/types/vocab";
import type { Traits } from "@/types/user";
import type { Gender, HairStyle, EyeShape } from "@/types/character";
import { resolveCharacterTextureKey } from "@/lib/characterLayers";
import { effectiveCritRateBonus, effectiveMaxHp, effectiveTimeLimitMs } from "@/lib/traits";
import { computeSkillBonus } from "@/lib/skills";
import { playSfx } from "@/lib/sfx";
import { TIER_LABELS, type JamoTier } from "@/types/jamo";
import { EQUIPMENT_RARITY_COLORS, type EquipmentRarity } from "@/types/equipment";
import { WEAPON_RARITY_VISUALS, weaponTextureKey } from "@/lib/weaponVisuals";
import { GAME_HEIGHT, GAME_WIDTH } from "../constants";
import { setupScreenCamera } from "../camera";
import { setImageGlow } from "../glow";
import { createTextStyle } from "../textStyle";

type TurnMode = "attack" | "defense";

// 캐릭터/몬스터 초상을 화면 대각선(왼쪽 하단 vs 오른쪽 상단)에 배치 — 문제/선택지 UI가
// 화면 중앙~하단을 차지하므로 두 초상이 겹치지 않는 자리를 고른 것.
const PLAYER_AVATAR_X = 130;
const PLAYER_AVATAR_Y = 480;
const PLAYER_AVATAR_HEIGHT = 150;

const MONSTER_AVATAR_X = 720;
const MONSTER_AVATAR_Y = 120;
const MONSTER_AVATAR_HEIGHT = 100;

// 4단계: 전투 템포 개선 — 기존 대비 대략 절반 (흔들림 60→30, 반투명 70→35, 턴 사이 대기 1400→800)
const SHAKE_DURATION_MS = 30;
const FLASH_DURATION_MS = 35;
const TURN_PACING_MS = 800;

// 타격 반짝이(파티클 버스트) — 크리티컬일수록 더 화려하게(개수/색상/속도 전부 증폭).
// 플레이어가 몬스터를 맞출 때는 spawnHitSparkle에 무기 등급(weaponRarity)을 함께 넘겨 이 기본
// 색상/개수를 등급별로 덮어쓴다(WEAPON_RARITY_VISUALS 참고) — 플레이어가 맞는 경우는 자신의
// 무기와 무관하므로 rarity 없이 이 기본값을 그대로 쓴다.
const SPARK_TEXTURE_KEY = "sfx-spark";
const SPARK_COLORS_NORMAL = [0xffffff, 0xffe066];
const SPARK_COLORS_CRITICAL = [0xffe066, 0xff9d3d, 0xffffff];
const SPARK_COUNT_NORMAL = 6;
const SPARK_COUNT_CRITICAL = 14;

// 13단계: 등급별 완성 이미지(public/assets/weapons/brush_{rarity}.png)가 인제스트되면서 실제
// 무기 스프라이트를 휘두르는 연출로 교체 — 궤적(먹물) 도형은 그대로 유지하되 색상만 무기 등급
// 기준(WEAPON_RARITY_VISUALS[rarity].inkColor)으로 바뀐다. 크리티컬 강조색은 기존 설계(금색)를
// 그대로 유지 — "크리티컬 = 항상 화려한 한 방"이라는 신호를 등급과 무관하게 일관되게 준다.
const BRUSH_TRAIL_COLOR_CRITICAL = 0xffe066;
const BRUSH_TRAIL_WIDTH_NORMAL = 4;
const BRUSH_TRAIL_WIDTH_CRITICAL = 8;
const BRUSH_TRAIL_DURATION_NORMAL = 300;
const BRUSH_TRAIL_DURATION_CRITICAL = 450;
const BRUSH_SWING_ROTATION = 0.35; // 라디안 — 플레이어 아바타가 휘두르는 회전 폭

// 무기 스프라이트 — 플레이어 아바타 옆(손 위치 근사)에 등급별 붓 이미지를 잠깐 띄워 휘두른다.
const WEAPON_SPRITE_HEIGHT = 90;
const WEAPON_OFFSET_X = 55; // 플레이어 아바타 기준 오른쪽(몬스터 방향)
const WEAPON_OFFSET_Y = -50; // 플레이어 아바타 기준 위쪽(손 높이 근사)
const WEAPON_SWING_DURATION_MS = 90;
const WEAPON_FADE_DURATION_MS = 150;

interface BattleSceneData {
  monsterConfig: MonsterConfig;
  forced?: boolean;
}

interface JamoDropInfo {
  jamo: string;
  tier: JamoTier;
}

// 전투 종료 시 FieldScene에 알리는 결과 — "cancelled"는 서버가 전투 시작 자체를 거부한 경우
// (리스폰 전 몬스터, 레벨 미달 등)라 승패 처리 없이 필드로만 돌아간다.
type BattleEndOutcome = "win" | "lose" | "cancelled";

interface BattleResultResponse {
  outcome: "win" | "lose";
  level: number;
  exp: number;
  gold: number;
  leveledUp: boolean;
  expChange: number;
  goldChange: number;
  traitPoints: number;
  skillPoints: number;
  combatPower: number;
  jamoDropped: JamoDropInfo | null;
  outfitGiftTier: number | null;
  unlockedAchievements: { id: string; title: string }[];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class BattleScene extends Phaser.Scene {
  private monsterConfig!: MonsterConfig;
  private forced = false;
  private battleManager!: BattleManager;
  private timeLimitMs = 10000;

  private monsterAvatar!: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
  private playerAvatar!: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
  private monsterHpBar!: Phaser.GameObjects.Rectangle;
  private playerHpBar!: Phaser.GameObjects.Rectangle;
  private monsterHpMax = 1;
  private playerHpMax = 1;

  private questionText?: Phaser.GameObjects.Text;
  private modeText?: Phaser.GameObjects.Text;
  private resultText?: Phaser.GameObjects.Text;
  private choiceButtons: Phaser.GameObjects.Rectangle[] = [];
  private choiceLabels: Phaser.GameObjects.Text[] = [];
  private timerBar?: Phaser.GameObjects.Rectangle;
  private timerBarBg?: Phaser.GameObjects.Rectangle;
  private timerEvent?: Phaser.Time.TimerEvent;

  private currentItem?: VocabItem;
  private questionStartedAt = 0;
  private answered = false;
  private endOverlayGroup: Phaser.GameObjects.GameObject[] = [];
  // 13단계: 장착한 무기(대형 붓) 등급 — 미장착이어도 맨손이 아니라 커먼 붓을 든 것으로 취급(기본값).
  private weaponRarity: EquipmentRarity = "common";
  // /api/battle/start가 발급한 1회용 전투 id — 결과 저장 시 이 id로만 보상이 확정된다.
  private battleId: string | null = null;

  constructor() {
    super("BattleScene");
  }

  init(data: BattleSceneData) {
    this.monsterConfig = data.monsterConfig;
    this.forced = data.forced ?? false;
    this.answered = false;
    this.battleId = null;
  }

  // FieldScene.preload()와 동일하게 텍스처 매니저가 게임 인스턴스 전역이라 exists 체크로 중복
  // 로드를 피한다 — BattleScene은 scene.launch()로 전투마다 새로 부트되므로(FieldScene.ts 참고)
  // 매번 preload가 실행되지만, 이미 로드된 텍스처는 다시 요청하지 않는다.
  preload() {
    (Object.keys(WEAPON_RARITY_VISUALS) as EquipmentRarity[]).forEach((rarity) => {
      const key = weaponTextureKey(rarity);
      if (!this.textures.exists(key)) {
        this.load.image(key, WEAPON_RARITY_VISUALS[rarity].iconUrl);
      }
    });
  }

  create() {
    setupScreenCamera(this);
    const queue = this.registry.get("queue") as VocabItem[];
    const playerStats = this.registry.get("playerStats") as PlayerStats;
    const traits = (this.registry.get("traits") as Traits) ?? { luck: 0, speed: 0, focus: 0, vitality: 0 };
    const learnedSkills = (this.registry.get("learnedSkills") as Record<string, number>) ?? {};

    this.timeLimitMs = effectiveTimeLimitMs(traits.speed, this.monsterConfig.jamoDropTier);
    const critRateBonus = effectiveCritRateBonus(traits.luck, computeSkillBonus(learnedSkills, "critRateBonus"));
    const guardMercyChance = computeSkillBonus(learnedSkills, "guardMercyChance");
    const comboKeepAllowance = learnedSkills.comboKeeper ?? 0;
    const playerMaxHp = effectiveMaxHp(playerStats.maxHp, traits.vitality);

    this.battleManager = new BattleManager(
      { hp: playerMaxHp, maxHp: playerMaxHp, attack: playerStats.attack },
      { hp: this.monsterConfig.maxHp, maxHp: this.monsterConfig.maxHp, attack: this.monsterConfig.attack },
      queue,
      {
        timeLimitMs: this.timeLimitMs,
        critRateBonus,
        focusStat: traits.focus,
        guardMercyChance,
        comboKeepAllowance,
      }
    );
    this.playerHpMax = playerMaxHp;
    this.monsterHpMax = this.monsterConfig.maxHp;

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x14100f).setDepth(0);
    this.ensureSparkTexture();

    // 17단계(레이어링 시스템 완전 폐기) 이후로는 outfitTier 전 구간(1/2/3)에서 Player.ts와
    // 동일한 프리셋별 완성형 텍스처를 그대로 쓴다 — 예전엔 BattleScene이 Player 클래스를 쓰지
    // 않는다는 이유로 tier3(프리셋 매칭 시)만 반영하고 tier1/2는 항상 대머리 고정 텍스처였는데,
    // 이제 모든 티어가 완성형 단일 이미지라 그 구분 자체가 사라졌다.
    const gender = (this.registry.get("characterGender") as Gender | undefined) ?? "male";
    const hairStyle = (this.registry.get("characterHairStyle") as HairStyle | undefined) ?? "style1";
    const eyeShape = (this.registry.get("characterEyeShape") as EyeShape | undefined) ?? "style1";
    const outfitTier = (this.registry.get("characterOutfitTier") as number | undefined) ?? 1;
    const playerTextureKey = resolveCharacterTextureKey(gender, hairStyle, eyeShape, outfitTier);
    this.playerAvatar = this.createAvatar(
      PLAYER_AVATAR_X,
      PLAYER_AVATAR_Y,
      playerTextureKey,
      PLAYER_AVATAR_HEIGHT,
      0x4da6ff,
      60
    );
    this.monsterAvatar = this.createAvatar(
      MONSTER_AVATAR_X,
      MONSTER_AVATAR_Y,
      this.monsterConfig.monsterType,
      MONSTER_AVATAR_HEIGHT,
      this.monsterConfig.color,
      80
    );

    // 네임드 몬스터 은은한 보라 글로우 — 필드의 Monster.ts와 동일 색상(계층 구분 생기면 조건부로 변경)
    if (this.monsterAvatar instanceof Phaser.GameObjects.Image) {
      setImageGlow(this.monsterAvatar, NAMED_MONSTER_GLOW_COLOR);
    }
    // 칭호(title) 장착 시 등급별 글로우 — /play page.tsx가 registry.set('equippedTitleRarity', ...)로 흘려보냄
    const titleRarity = this.registry.get("equippedTitleRarity") as EquipmentRarity | null;
    if (titleRarity && this.playerAvatar instanceof Phaser.GameObjects.Image) {
      setImageGlow(this.playerAvatar, EQUIPMENT_RARITY_COLORS[titleRarity]);
    }
    // 13단계: 장착한 무기 등급 — 붓 스프라이트/타격 파티클 연출에 사용(미장착 시 커먼 취급).
    this.weaponRarity = (this.registry.get("equippedWeaponRarity") as EquipmentRarity | null) ?? "common";

    this.add.rectangle(200, 40, 200, 16, 0x333333).setDepth(1);
    this.playerHpBar = this.add.rectangle(100, 40, 200, 16, 0x44ff88).setOrigin(0, 0.5).setDepth(2);
    this.add.rectangle(600, 40, 200, 16, 0x333333).setDepth(1);
    this.monsterHpBar = this.add.rectangle(500, 40, 200, 16, 0xff4444).setOrigin(0, 0.5).setDepth(2);

    this.add.text(120, 62, "플레이어", createTextStyle({ fontSize: "12px", color: "#cccccc" })).setDepth(2);
    this.add.text(560, 62, "몬스터", createTextStyle({ fontSize: "12px", color: "#cccccc" })).setDepth(2);
    if (this.forced) {
      this.add
        .text(GAME_WIDTH / 2, 62, "강제 조우!", createTextStyle({ fontSize: "12px", color: "#ff6b6b" }))
        .setOrigin(0.5)
        .setDepth(2);
    }

    void this.beginBattle();
  }

  // 첫 문제를 내기 전에 서버에 전투 세션을 연다 — 서버가 맵 데이터로 상대 몬스터(레벨/HP/드랍
  // 티어)를 확정해두고, 결과는 이 세션 기준으로만 인정한다. 거부되면 승패 없이 필드로 돌아간다.
  private async beginBattle() {
    this.showEndOverlay("전투 준비 중...");
    const mapId = (this.registry.get("currentMapId") as string | undefined) ?? "beginner-field";
    const result = await postWithAuth<{ battleId: string }>("/api/battle/start", {
      mapId,
      spawnIndex: spawnIndexFromMonsterId(this.monsterConfig.id),
      forced: this.forced,
    });
    if (!result.ok) {
      this.showEndOverlay(`전투를 시작할 수 없습니다.\n${result.error}`, "cancelled");
      return;
    }
    this.battleId = result.data.battleId;
    this.clearEndOverlay();
    this.askQuestion("attack");
  }

  update() {
    if (this.timerBar && this.timerEvent && !this.timerEvent.hasDispatched) {
      const ratio = Phaser.Math.Clamp(1 - this.timerEvent.getElapsed() / this.timeLimitMs, 0, 1);
      this.timerBar.scaleX = ratio;
    }
  }

  private clearQuestionUI() {
    this.questionText?.destroy();
    this.modeText?.destroy();
    this.resultText?.destroy();
    this.timerBar?.destroy();
    this.timerBarBg?.destroy();
    this.choiceButtons.forEach((btn) => btn.destroy());
    this.choiceLabels.forEach((label) => label.destroy());
    this.choiceButtons = [];
    this.choiceLabels = [];
    this.timerEvent?.remove(false);
  }

  private askQuestion(mode: TurnMode) {
    this.clearQuestionUI();
    this.answered = false;

    const item = this.battleManager.nextQuestion();
    this.currentItem = item;
    this.questionStartedAt = this.time.now;

    const promptLabels = CONTENT_TYPE_PROMPT_LABELS[getContentType(item)];
    const label = mode === "attack" ? promptLabels.attack : promptLabels.defense;
    this.modeText = this.add
      .text(
        GAME_WIDTH / 2,
        100,
        label,
        createTextStyle({
          fontSize: "18px",
          color: mode === "attack" ? "#8fd694" : "#ff9d9d",
        })
      )
      .setOrigin(0.5)
      .setDepth(2);

    this.questionText = this.add
      .text(
        GAME_WIDTH / 2,
        140,
        item.exampleSentence,
        createTextStyle({
          fontSize: "20px",
          color: "#ffffff",
          wordWrap: { width: 600 },
          align: "center",
        })
      )
      .setOrigin(0.5)
      .setDepth(2);

    this.timerBarBg = this.add.rectangle(GAME_WIDTH / 2, 190, 400, 10, 0x333333).setDepth(2);
    this.timerBar = this.add.rectangle(200, 190, 400, 10, 0xffcc00).setOrigin(0, 0.5).setDepth(2);

    const choices = shuffle(item.choices);
    choices.forEach((choice, i) => this.createChoiceButton(choice, i, mode));

    this.timerEvent = this.time.addEvent({
      delay: this.timeLimitMs,
      callback: () => this.handleAnswer(mode, null),
    });
  }

  private createChoiceButton(choice: string, index: number, mode: TurnMode) {
    const cols = 2;
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = GAME_WIDTH / 2 - 150 + col * 300;
    const y = 260 + row * 60;

    const bg = this.add
      .rectangle(x, y, 260, 44, 0x2a3b2e)
      .setStrokeStyle(2, 0x4da6ff)
      .setDepth(2)
      .setInteractive({ useHandCursor: true });
    const label = this.add
      .text(x, y, choice, createTextStyle({ fontSize: "16px", color: "#ffffff" }))
      .setOrigin(0.5)
      .setDepth(2);

    bg.on("pointerdown", () => {
      playSfx("click");
      this.handleAnswer(mode, choice);
    });
    bg.on("pointerover", () => bg.setFillStyle(0x3c5442));
    bg.on("pointerout", () => bg.setFillStyle(0x2a3b2e));

    this.choiceButtons.push(bg);
    this.choiceLabels.push(label);
  }

  private handleAnswer(mode: TurnMode, choice: string | null) {
    if (this.answered || !this.currentItem) return;
    this.answered = true;
    this.timerEvent?.remove(false);

    const elapsed = this.time.now - this.questionStartedAt;
    const isCorrect = choice !== null && choice === this.currentItem.answer;
    this.choiceButtons.forEach((btn) => btn.disableInteractive());

    if (mode === "attack") {
      const outcome = this.battleManager.submitAttack(this.currentItem, choice, elapsed);
      this.monsterHpBar.scaleX = Phaser.Math.Clamp(outcome.monsterHp / this.monsterHpMax, 0, 1);
      // 공격 성공 → 몬스터 피격 + 붓 휘두르는 연출, 공격 실패 → 플레이어 피격 연출
      if (isCorrect) {
        this.flashAndShake(this.monsterAvatar, 1, outcome.critical, this.weaponRarity);
        this.spawnBrushSwing(outcome.critical);
      } else {
        this.flashAndShake(this.playerAvatar, -1);
      }
      playSfx(!isCorrect ? "incorrect" : outcome.critical ? "critical" : "correct");
      this.showResultText(isCorrect, outcome.critical);
      this.time.delayedCall(TURN_PACING_MS, () => {
        if (this.battleManager.isMonsterDefeated()) this.finishBattle("win");
        else this.askQuestion("defense");
      });
    } else {
      const outcome = this.battleManager.submitDefense(this.currentItem, choice);
      this.playerHpBar.scaleX = Phaser.Math.Clamp(outcome.playerHp / this.playerHpMax, 0, 1);
      // 방어 실패 → 플레이어 피격 연출 (방어 성공은 연출 없음)
      if (!isCorrect) this.flashAndShake(this.playerAvatar, -1);
      playSfx(isCorrect ? "correct" : "incorrect");
      this.showResultText(isCorrect, false);
      this.time.delayedCall(TURN_PACING_MS, () => {
        if (this.battleManager.isPlayerDefeated()) this.finishBattle("lose");
        else this.askQuestion("attack");
      });
    }
  }

  // 텍스처가 로드돼 있으면(FieldScene preload에서 이미 로드됨 — 텍스처 매니저는 씬이 아니라
  // 게임 인스턴스 전역이라 다시 로드할 필요 없음) 이미지로, 없으면 기존 사각형 placeholder로 대체
  private createAvatar(
    x: number,
    y: number,
    textureKey: string,
    displayHeight: number,
    fallbackColor: number,
    fallbackSize: number
  ): Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle {
    if (this.textures.exists(textureKey)) {
      const image = this.add.image(x, y, textureKey).setDepth(1);
      image.setScale(displayHeight / image.height);
      return image;
    }
    return this.add.rectangle(x, y, fallbackSize, fallbackSize, fallbackColor).setDepth(1);
  }

  // 피격 연출: 좌우로 흔들리면서(shake) 동시에 반투명해졌다 돌아오는(flash) 트윈 + 타격 반짝이 파티클.
  // rarity는 "이 타격이 플레이어 자신의 무기로 낸 것"일 때만 넘긴다(몬스터에게 맞을 때는 무관하므로 생략).
  private flashAndShake(
    target: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle,
    dir: 1 | -1,
    critical = false,
    rarity?: EquipmentRarity
  ) {
    this.tweens.add({
      targets: target,
      x: target.x + 12 * dir,
      duration: SHAKE_DURATION_MS,
      yoyo: true,
      repeat: 3,
    });
    this.tweens.add({
      targets: target,
      alpha: 0.25,
      duration: FLASH_DURATION_MS,
      yoyo: true,
      repeat: 2,
    });
    this.spawnHitSparkle(target.x, target.y, critical, rarity);
  }

  // 매번 새 텍스처를 만들지 않도록(텍스처 매니저는 씬이 아니라 게임 인스턴스 전역) 없을 때만 생성.
  // 흰 원 하나만 그려두고, 실제 색상은 파티클 emitter의 tint 옵션으로 입힌다.
  private ensureSparkTexture() {
    if (this.textures.exists(SPARK_TEXTURE_KEY)) return;
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.fillCircle(4, 4, 4);
    g.generateTexture(SPARK_TEXTURE_KEY, 8, 8);
    g.destroy();
  }

  // 타격 반짝이: 짧은 파티클 버스트 후 자동 소멸. 크리티컬이면 개수/색상/속도를 전부 키운다.
  // 13단계: rarity가 주어지면(플레이어 자신의 무기로 낸 타격) 색상을 등급 고유색으로 덮어쓰고
  // 개수에 등급별 배율을 곱한다 — "커먼은 회색/적게, 레전더리는 금빛+많게"(CLAUDE.md 참고).
  private spawnHitSparkle(x: number, y: number, critical: boolean, rarity?: EquipmentRarity) {
    if (!this.textures.exists(SPARK_TEXTURE_KEY)) return;
    const baseCount = critical ? SPARK_COUNT_CRITICAL : SPARK_COUNT_NORMAL;
    const visuals = rarity ? WEAPON_RARITY_VISUALS[rarity] : null;
    const count = Math.round(baseCount * (visuals?.sparkCountMultiplier ?? 1));
    const colors = visuals ? visuals.sparkColors : critical ? SPARK_COLORS_CRITICAL : SPARK_COLORS_NORMAL;
    const lifespan = critical ? 450 : 300;
    const emitter = this.add
      .particles(x, y, SPARK_TEXTURE_KEY, {
        lifespan,
        speed: { min: 60, max: critical ? 220 : 140 },
        scale: { start: critical ? 1.2 : 0.7, end: 0 },
        alpha: { start: 1, end: 0 },
        tint: colors,
        emitting: false,
      })
      .setDepth(3);
    emitter.explode(count);
    this.time.delayedCall(lifespan + 50, () => emitter.destroy());
  }

  // 붓 공격 연출: 플레이어 아바타를 짧게 회전시켜 휘두르는 느낌을 주고, 플레이어→몬스터 방향으로
  // 휘어지는 먹물 궤적(QuadraticBezier 곡선)을 그렸다가 페이드아웃 후 destroy — spawnHitSparkle과
  // 동일하게 "그리고 나서 자동 소멸"하는 일회성 연출. flashAndShake와 동시에 트리거해서
  // 턴 페이싱(TURN_PACING_MS)을 늘리지 않는다.
  // 13단계: 궤적 색상을 장착 무기 등급의 먹물색(WEAPON_RARITY_VISUALS)으로 교체 + 실제 붓
  // 이미지를 손 위치에 잠깐 띄워 함께 휘두른다(spawnWeaponSprite).
  private spawnBrushSwing(critical: boolean) {
    const rotation = critical ? BRUSH_SWING_ROTATION * 1.4 : BRUSH_SWING_ROTATION;
    this.tweens.add({
      targets: this.playerAvatar,
      rotation,
      duration: 90,
      yoyo: true,
      ease: "Sine.easeOut",
    });

    this.spawnWeaponSprite(critical);

    const start = new Phaser.Math.Vector2(
      this.playerAvatar.x,
      this.playerAvatar.y - this.playerAvatar.displayHeight / 2
    );
    const end = new Phaser.Math.Vector2(this.monsterAvatar.x, this.monsterAvatar.y);
    const control = new Phaser.Math.Vector2((start.x + end.x) / 2, Math.min(start.y, end.y) - 120);
    const curve = new Phaser.Curves.QuadraticBezier(start, control, end);

    const color = critical ? BRUSH_TRAIL_COLOR_CRITICAL : WEAPON_RARITY_VISUALS[this.weaponRarity].inkColor;
    const width = critical ? BRUSH_TRAIL_WIDTH_CRITICAL : BRUSH_TRAIL_WIDTH_NORMAL;
    const duration = critical ? BRUSH_TRAIL_DURATION_CRITICAL : BRUSH_TRAIL_DURATION_NORMAL;

    const trail = this.add.graphics().setDepth(2);
    trail.lineStyle(width, color, 0.9);
    curve.draw(trail, 32);

    this.tweens.add({
      targets: trail,
      alpha: 0,
      duration,
      onComplete: () => trail.destroy(),
    });
  }

  // 무기 스프라이트: 장착 등급의 붓 이미지를 플레이어 손 위치 근사 좌표에 띄우고 아바타와 함께
  // 짧게 회전시킨 뒤 페이드아웃하며 destroy(매 공격마다 새로 생성 — 상시 유지하지 않음, 장비창
  // 아이콘과 달리 전투 중엔 "휘두르는 순간"에만 등장하는 연출이라 이 편이 더 자연스럽다).
  private spawnWeaponSprite(critical: boolean) {
    const key = weaponTextureKey(this.weaponRarity);
    if (!this.textures.exists(key)) return;

    const sprite = this.add
      .image(this.playerAvatar.x + WEAPON_OFFSET_X, this.playerAvatar.y + WEAPON_OFFSET_Y, key)
      .setOrigin(0.5, 0.9)
      .setDepth(2);
    sprite.setScale(WEAPON_SPRITE_HEIGHT / sprite.height);

    const rotation = (critical ? BRUSH_SWING_ROTATION * 1.4 : BRUSH_SWING_ROTATION) * -1;
    this.tweens.add({
      targets: sprite,
      rotation,
      duration: WEAPON_SWING_DURATION_MS,
      yoyo: true,
      ease: "Sine.easeOut",
      onComplete: () => {
        this.tweens.add({
          targets: sprite,
          alpha: 0,
          duration: WEAPON_FADE_DURATION_MS,
          onComplete: () => sprite.destroy(),
        });
      },
    });
  }

  private showResultText(isCorrect: boolean, critical: boolean) {
    const message = !isCorrect ? "오답!" : critical ? "크리티컬 성공!" : "성공!";
    this.resultText = this.add
      .text(
        GAME_WIDTH / 2,
        340,
        message,
        createTextStyle({
          fontSize: "22px",
          color: isCorrect ? "#ffe066" : "#ff6b6b",
          fontStyle: "bold",
        })
      )
      .setOrigin(0.5)
      .setDepth(2);
  }

  // localOutcome은 화면 연출용 예상치일 뿐 — 실제 승패와 보상은 서버가 턴 기록을 재현해 정한
  // data.outcome을 따른다(/api/battle/result 참고).
  private async finishBattle(localOutcome: "win" | "lose") {
    this.clearQuestionUI();
    this.showEndOverlay("결과 저장 중...");

    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch("/api/battle/result", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken ?? ""}`,
        },
        body: JSON.stringify({ battleId: this.battleId, turns: this.battleManager.log }),
      });

      if (!res.ok) {
        const errorBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errorBody.error ?? `API ${res.status}`);
      }
      const data = (await res.json()) as BattleResultResponse;
      const outcome = data.outcome;

      if (data.leveledUp) playSfx("levelUp");

      // 다음 전투부터 갱신된 특성/스킬 포인트·전투력이 반영되도록 registry도 함께 갱신
      this.registry.set("traitPoints", data.traitPoints);
      this.registry.set("skillPoints", data.skillPoints);
      this.registry.set("combatPower", data.combatPower);
      this.game.events.emit("user-summary-updated", {
        level: data.level,
        exp: data.exp,
        gold: data.gold,
        traitPoints: data.traitPoints,
        skillPoints: data.skillPoints,
        combatPower: data.combatPower,
        jamoDropped: data.jamoDropped,
        outfitGiftTier: data.outfitGiftTier,
        unlockedAchievements: data.unlockedAchievements,
      });

      const jamoLine = data.jamoDropped
        ? `\n자모 획득: ${data.jamoDropped.jamo} (${TIER_LABELS[data.jamoDropped.tier]})`
        : "";
      const summary =
        outcome === "win"
          ? `승리! Lv.${data.level} / EXP ${data.exp} (+${data.expChange}) / 골드 ${data.gold} (+${data.goldChange})${data.leveledUp ? "\n레벨업!" : ""}${jamoLine}`
          : `패배... EXP ${data.expChange} — 필드로 복귀합니다.\n현재 Lv.${data.level} / EXP ${data.exp}`;
      this.showEndOverlay(summary, outcome);
    } catch (err) {
      console.error("[battle] 결과 저장 실패", err);
      const reason = err instanceof Error ? err.message : "";
      this.showEndOverlay(`결과 저장 실패\n${reason}`, localOutcome);
    }
  }

  private clearEndOverlay() {
    this.endOverlayGroup.forEach((obj) => obj.destroy());
    this.endOverlayGroup = [];
  }

  private showEndOverlay(message: string, buttonOutcome?: BattleEndOutcome) {
    this.clearEndOverlay();

    const panel = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 500, 220, 0x000000, 0.75).setDepth(3);
    const text = this.add
      .text(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2 - 30,
        message,
        createTextStyle({
          fontSize: "20px",
          color: "#ffffff",
          align: "center",
        })
      )
      .setOrigin(0.5)
      .setDepth(4);

    this.endOverlayGroup.push(panel, text);

    if (buttonOutcome) {
      const bg = this.add
        .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 60, 160, 44, 0x2a3b2e)
        .setStrokeStyle(2, 0x4da6ff)
        .setDepth(4)
        .setInteractive({ useHandCursor: true });
      const label = this.add
        .text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 60, "돌아가기", createTextStyle({ fontSize: "16px", color: "#ffffff" }))
        .setOrigin(0.5)
        .setDepth(4);

      bg.once("pointerdown", () => {
        playSfx("click");
        this.game.events.emit("battle-ended", { outcome: buttonOutcome, monsterId: this.monsterConfig.id });
        this.scene.stop();
      });

      this.endOverlayGroup.push(bg, label);
    }
  }
}
