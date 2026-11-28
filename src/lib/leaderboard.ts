import type { LeaderboardStatsDoc } from "@/types/leaderboard";

// 전투 승리(레벨업 포함)/자모 챌린지 완료 지점에서 재사용 — 각 라우트가 자기 트랜잭션 안에서
// 이미 계산해둔 최종 진행도로 leaderboardStats/{uid}를 함께 갱신한다.
// 12.19단계(API 전환): nickname/discriminator(계정 단위, users/{uid} 루트)와
// wordsCreatedCount/combatPower/level(트랙 단위, trackProgress/{track})이 서로 다른 문서에
// 있어 인자를 둘로 분리했다 — 호출부는 resolveActiveTrackContext()가 이미 읽어둔 userSnap과
// progress에서 각각 뽑아 넘긴다.
// 닉네임/디스크리미네이터는 set-nickname 이전엔 null일 수 있으나, 실제로 이 함수가 호출되는
// 시점(전투/챌린지 완료)엔 온보딩 순서상 이미 닉네임이 설정돼 있다 — 방어적으로만 기본값 처리.
export function buildLeaderboardStats(
  identity: { nickname: string | null; discriminator: string | null },
  progress: { wordsCreatedCount: number; combatPower: number; level: number }
): LeaderboardStatsDoc {
  return {
    nickname: identity.nickname ?? "???",
    discriminator: identity.discriminator ?? "0000",
    wordsCreatedCount: progress.wordsCreatedCount,
    combatPower: progress.combatPower,
    level: progress.level,
    updatedAt: Date.now(),
  };
}
