// 몬스터 리스폰 규칙 — 클라이언트(MonsterSpawner)와 서버(처치 쿨다운 검증)가 같은 값을 공유한다.
export const RESPAWN_DELAY_MS = 8000;
// 12.16단계(필드 맵 확장): 리스폰 간격에 ±25% 랜덤성을 줘서 여러 스폰 포인트가 항상 같은
// 박자로 동시에 리팝되는 단조로움을 줄인다.
export const RESPAWN_JITTER_RATIO = 0.25;

// 서버는 같은 스폰 포인트를 이 시간 안에 다시 처치했다는 요청을 거부한다 — 클라이언트의 최소
// 리스폰 간격(8000×0.75=6000ms)에서 네트워크/시계 오차 여유 1초를 뺀 값. 클라이언트 리스폰
// 타이머는 씬 시계라 전투 중(FieldScene 일시정지) 멈추므로 실제 경과 시간은 항상 이보다 길다.
export const SPAWN_KILL_COOLDOWN_MS = RESPAWN_DELAY_MS * (1 - RESPAWN_JITTER_RATIO) - 1000;

// MonsterSpawner가 몬스터 id를 `monster-${spawnIndex}`로 만든다 — 서버에 "몇 번째 스폰 포인트"를
// 알려줄 때 이 규칙을 역으로 쓴다.
export function spawnIndexFromMonsterId(monsterId: string): number {
  return Number(monsterId.split("-")[1]);
}

export function spawnKey(mapId: string, spawnIndex: number): string {
  return `${mapId}#${spawnIndex}`;
}
