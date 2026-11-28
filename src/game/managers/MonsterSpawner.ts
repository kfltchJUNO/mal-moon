import Phaser from "phaser";
import { Monster, type MonsterConfig } from "../entities/Monster";
import type { MapSpawnPoint } from "@/types/map";

const RESPAWN_DELAY_MS = 8000;
// 12.16단계(필드 맵 확장): 리스폰 간격에 ±25% 랜덤성을 줘서 여러 스폰 포인트가 항상 같은
// 박자로 동시에 리팝되는 단조로움을 줄인다.
const RESPAWN_JITTER_RATIO = 0.25;

export class MonsterSpawner {
  private scene: Phaser.Scene;
  private monsters = new Map<string, Monster>();
  private spawnPoints: MapSpawnPoint[];

  constructor(scene: Phaser.Scene, spawnPoints: MapSpawnPoint[]) {
    this.scene = scene;
    this.spawnPoints = spawnPoints;
    spawnPoints.forEach((point, i) => this.spawn(`monster-${i}`, point));
  }

  // spawnZoneWidth/Height가 있으면 x,y를 사각형 중심으로 보고 그 안의 랜덤 좌표를, 없으면
  // (구형 데이터) 기존처럼 고정 좌표를 그대로 반환한다 — 최초 스폰과 리스폰 둘 다 이 함수를 거친다.
  private resolveSpawnPosition(point: MapSpawnPoint): { x: number; y: number } {
    if (!point.spawnZoneWidth || !point.spawnZoneHeight) {
      return { x: point.x, y: point.y };
    }
    const halfW = point.spawnZoneWidth / 2;
    const halfH = point.spawnZoneHeight / 2;
    return {
      x: point.x + Phaser.Math.Between(-halfW, halfW),
      y: point.y + Phaser.Math.Between(-halfH, halfH),
    };
  }

  private spawn(id: string, point: MapSpawnPoint) {
    const { x, y } = this.resolveSpawnPosition(point);
    const config: MonsterConfig = {
      id,
      x,
      y,
      color: point.color,
      monsterType: point.monsterType,
      maxHp: point.maxHp,
      attack: point.attack,
      level: point.level,
      baseMonsterPower: point.baseMonsterPower,
      patrolRadius: point.patrolRadius,
      jamoDropTier: point.jamoDropTier,
      monsterTier: point.monsterTier,
      name: point.name,
    };
    const monster = new Monster(this.scene, config);
    monster.startPatrol();
    this.monsters.set(id, monster);
  }

  getAll(): Monster[] {
    return Array.from(this.monsters.values());
  }

  defeat(id: string) {
    const monster = this.monsters.get(id);
    if (!monster) return;
    const index = Number(id.split("-")[1]);
    const point = this.spawnPoints[index];
    monster.destroy();
    this.monsters.delete(id);
    const jitter = 1 + Phaser.Math.FloatBetween(-RESPAWN_JITTER_RATIO, RESPAWN_JITTER_RATIO);
    this.scene.time.delayedCall(RESPAWN_DELAY_MS * jitter, () => {
      if (this.scene.scene.isActive() && point) this.spawn(id, point);
    });
  }
}
