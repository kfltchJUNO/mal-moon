import Phaser from "phaser";
import { TIER_COLORS_NUMERIC, type JamoTier } from "@/types/jamo";
import type { MonsterTier } from "@/types/map";

export interface MonsterConfig {
  id: string;
  x: number;
  y: number;
  color: number;
  monsterType: string;
  maxHp: number;
  attack: number;
  level: number;
  baseMonsterPower: number;
  patrolRadius: number;
  jamoDropTier: JamoTier;
  monsterTier: MonsterTier;
  // 커먼몹 표시 이름(예: "토끼") — QuickBattlePanel 등에서 사용
  name?: string;
}

// 필드에서의 시각적 크기(긴 변 기준). trim된 원본 이미지는 몬스터마다 종횡비가 제각각이라
// 항상 이 크기로 스케일해 기존 32px 사각형 placeholder와 비슷한 존재감을 유지한다.
const DISPLAY_SIZE = 44;
// 커먼몹은 8단계부터 전용 이미지(monster_common_*.png)를 쓴다 — monsterType은 spawn 데이터가
// 이미 정확한 텍스처 키를 넘겨주므로 여기서는 크기만 살짝 줄여 네임드와 시각적으로 구분한다.
const COMMON_DISPLAY_SCALE = 0.65;
// 미니몹(먹물 알갱이) — 8단계부터 티어별 전용 이미지(ink_droplet_{tier}.png)가 있으면 그걸 쓰고,
// 텍스처가 없는 경우(로드 실패 등)에만 기존 자모 티어 색상 원으로 폴백한다.
const MINI_MONSTER_RADIUS = 8;
const MINI_MONSTER_DISPLAY_SIZE = 28;

// 네임드 몬스터만 은은한 보라 글로우 — 커먼몹/미니몹은 오라 없음(CLAUDE.md "몬스터 전투 방식 3계층" 참고)
export const NAMED_MONSTER_GLOW_COLOR = 0xc084fc;
const NAMED_MONSTER_GLOW_STRENGTH = 2;

export class Monster {
  scene: Phaser.Scene;
  config: MonsterConfig;
  sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle | Phaser.GameObjects.Arc;
  private patrolTween?: Phaser.Tweens.Tween;

  constructor(scene: Phaser.Scene, config: MonsterConfig) {
    this.scene = scene;
    this.config = config;

    if (config.monsterTier === "mini") {
      // 미니몹(먹물 알갱이): 티어별 전용 이미지가 로드돼 있으면 그걸 쓰고, 클릭/탭으로 즉시
      // 처치 가능하게 인터랙티브 설정. 이미지가 없으면(로드 실패 등) 기존 색상 원으로 폴백.
      const inkDropletKey = `ink_droplet_${config.jamoDropTier}`;
      if (scene.textures.exists(inkDropletKey)) {
        const image = scene.add.image(config.x, config.y, inkDropletKey);
        image.setScale(MINI_MONSTER_DISPLAY_SIZE / Math.max(image.width, image.height));
        image.setInteractive({ useHandCursor: true });
        image.on("pointerdown", () => scene.events.emit("mini-monster-clicked", this));
        this.sprite = image;
      } else {
        const circle = scene.add.circle(config.x, config.y, MINI_MONSTER_RADIUS, TIER_COLORS_NUMERIC[config.jamoDropTier]);
        circle.setInteractive({ useHandCursor: true });
        circle.on("pointerdown", () => scene.events.emit("mini-monster-clicked", this));
        this.sprite = circle;
      }
    } else if (scene.textures.exists(config.monsterType)) {
      // 몬스터 이미지 에셋이 로드돼 있으면 사용, 없으면(에셋 미제작 몬스터) 기존 사각형 placeholder로 대체
      const image = scene.add.image(config.x, config.y, config.monsterType);
      const scale = (DISPLAY_SIZE / Math.max(image.width, image.height)) * (config.monsterTier === "common" ? COMMON_DISPLAY_SCALE : 1);
      image.setScale(scale);
      this.sprite = image;
      if (config.monsterTier === "named") {
        image.postFX?.addGlow(NAMED_MONSTER_GLOW_COLOR, NAMED_MONSTER_GLOW_STRENGTH, 0, false);
      }
      // 대규모 확장 2단계: grayscale-field 신규 아트 없이 기존 beginner 텍스처를 재사용하되,
      // 회색 틴트로 시각적으로 구분(Player.ts의 tintColor 패턴과 동일).
      if (config.jamoDropTier === "grayscale") {
        image.setTint(TIER_COLORS_NUMERIC.grayscale);
      }
    } else {
      this.sprite = scene.add.rectangle(config.x, config.y, 32, 32, config.color);
    }

    scene.physics.add.existing(this.sprite);
  }

  // 스폰 좌표 기준 반경 내 랜덤 지점으로 왕복 이동 (서버 동기화 없음, 클라이언트 로컬 전용)
  // physics body의 x/y를 직접 트윈해야 postUpdate()가 스프라이트/overlap 판정에 그대로 반영된다
  // (스프라이트 x/y를 직접 트윈하면 다음 물리 스텝에서 body 위치로 되돌아가 버림).
  // 다리 방향에 맞춰 좌우반전(setFacing)을 걸어서 가만히 떠 있는 placeholder가 아니라
  // 실제로 돌아다니는 것처럼 느껴지게 한다.
  startPatrol() {
    if (this.config.patrolRadius <= 0) return;
    const body = this.sprite.body as Phaser.Physics.Arcade.Body;
    const originX = body.x;
    const originY = body.y;
    const radius = this.config.patrolRadius;
    const targetX = originX + Phaser.Math.Between(-radius, radius);
    const targetY = originY + Phaser.Math.Between(-radius, radius);

    const facesLeftOnForwardLeg = targetX < originX;
    this.setFacing(facesLeftOnForwardLeg);

    this.patrolTween = this.scene.tweens.add({
      targets: body,
      x: targetX,
      y: targetY,
      duration: Phaser.Math.Between(2000, 4000),
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
      onYoyo: () => this.setFacing(!facesLeftOnForwardLeg),
      onRepeat: () => this.setFacing(facesLeftOnForwardLeg),
    });
  }

  private setFacing(faceLeft: boolean) {
    if (this.sprite instanceof Phaser.GameObjects.Image) {
      this.sprite.setFlipX(faceLeft);
    }
  }

  destroy() {
    this.patrolTween?.stop();
    this.sprite.destroy();
  }
}
