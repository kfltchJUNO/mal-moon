// 15단계(학습 리포트/도전 과제/도감) — 도전 과제(업적) 시스템 타입.
// 조건 판정은 서버(lib/achievementUnlock.ts)가 각 게임플레이 API 트랜잭션 안에서 수행한다
// (자모/골드 등 실제 재화와 달리 순수 기록/동기부여용이라 클라이언트 신뢰 위험이 낮지만,
// "이미 달성한 업적을 다시 안 준다"는 멱등성만큼은 서버가 unlockedAchievements 서브컬렉션
// 존재 여부로 항상 최종 검증한다).
export type AchievementConditionType = "firstWin" | "levelReached" | "wordsCompleted" | "monstersDefeated";

export interface AchievementCondition {
  type: AchievementConditionType;
  threshold: number;
}

// Firestore `achievements/{achievementId}` — 공개 읽기, 쓰기는 Admin SDK(시딩 스크립트)만
// (기존 카탈로그 컬렉션들과 동일 원칙).
export interface AchievementDoc {
  title: string;
  description: string;
  iconKey: string;
  condition: AchievementCondition;
}

// Firestore `users/{uid}/trackProgress/{track}/unlockedAchievements/{achievementId}` — 트랙별
// 진행도 분리(12.19단계) 원칙을 그대로 따른다. 요청 원문의 스키마는 `users/{uid}/unlockedAchievements`
// (계정 단위)였지만, 이 세션의 업적 조건(레벨/단어/몬스터 처치)이 전부 트랙별로 분리 집계되는
// trackProgress 값을 기준으로 판정되므로 잠금해제 기록도 같은 문서 하위에 두는 것이 일관적이다 —
// 계정 단위로 두면 예를 들어 standard 트랙에서 레벨 10을 달성해 잠긴 업적이 아직 레벨 1인
// absoluteBeginner 트랙에도 그대로 보이는 등, "활성 캐릭터의 트랙 기준으로 집계"라는 이번 요청의
// 핵심 요구사항과 충돌한다. CLAUDE.md에 결정사항으로 기록.
export interface UnlockedAchievementDoc {
  unlockedAt: number;
}

// 실제 아이콘 이미지 자산은 이번 세션 범위 밖(신규 화면 3종 + 기존 API 조건 체크 위주) —
// iconKey는 이모지 하나를 가리키는 문자열 키로 두고 클라이언트가 이 표로 렌더링한다.
// 나중에 실제 아이콘 원화가 들어오면 이 lookup만 이미지 경로로 바꾸면 된다.
export const ACHIEVEMENT_ICON_EMOJI: Record<string, string> = {
  trophy: "🏆",
  sprout: "🌱",
  star: "⭐",
  moon: "🌙",
  book: "📖",
  books: "📚",
  sword: "⚔️",
  crown: "👑",
};
