// API 호출 횟수 제한(고정 윈도우 카운터) — src/middleware.ts가 사용한다.
//
// 상태는 서버 인스턴스 메모리에만 있다. App Hosting(Cloud Run)이 인스턴스를 여러 개 띄우면
// 각자 따로 세므로 실제 허용량은 "한도 × 인스턴스 수"까지 늘어난다 — 정확한 전역 한도가 아니라
// 스크립트 폭주/비용 폭증을 막는 1차 방어선이다. 게임 보상 자체의 남용은 각 API의 서버 판정
// (스폰 쿨다운/최소 전투 시간/일일 제출 한도 등)이 따로 막는다.

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

interface WindowState {
  windowStart: number;
  count: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs: number;
}

const SWEEP_THRESHOLD = 5000;

export class FixedWindowLimiter {
  private windows = new Map<string, WindowState>();

  check(key: string, rule: RateLimitRule, now: number): RateLimitDecision {
    if (this.windows.size > SWEEP_THRESHOLD) this.sweep(now, rule.windowMs);

    const state = this.windows.get(key);
    if (!state || now - state.windowStart >= rule.windowMs) {
      this.windows.set(key, { windowStart: now, count: 1 });
      return { allowed: true, retryAfterMs: 0 };
    }
    if (state.count >= rule.limit) {
      return { allowed: false, retryAfterMs: rule.windowMs - (now - state.windowStart) };
    }
    state.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  // 키가 계속 쌓이지 않도록, 일정 크기를 넘으면 만료된 윈도우를 한 번에 정리한다.
  private sweep(now: number, windowMs: number) {
    this.windows.forEach((state, key) => {
      if (now - state.windowStart >= windowMs) this.windows.delete(key);
    });
  }
}

const MINUTE = 60_000;

// 경로 접두어별 한도(위에서부터 먼저 맞는 규칙 하나만 적용).
// - 로그인 사용자는 uid 단위: 학교는 한 반이 같은 공인 IP(NAT)를 쓰는 경우가 많아, IP 단위로 걸면
//   반 전체가 한도를 나눠 쓰게 된다.
// - 로그인 전 공개 API(아이디 중복 확인/가입)만 IP 단위 — 그래서 반 단위 동시 가입을 고려해 넉넉하게.
export interface RouteRateLimit extends RateLimitRule {
  bucket: string;
  prefix: string;
  keyBy: "uid" | "ip";
}

export const ROUTE_RATE_LIMITS: RouteRateLimit[] = [
  { bucket: "auth-check", prefix: "/api/auth/check-username", keyBy: "ip", limit: 120, windowMs: MINUTE },
  { bucket: "auth-signup", prefix: "/api/auth/signup-username", keyBy: "ip", limit: 60, windowMs: MINUTE },
  // Gemini 호출 — 유형별 일일 3회 한도(writingLimit.ts)와 별개로 분당 폭주만 막는다.
  { bucket: "writing", prefix: "/api/writing/", keyBy: "uid", limit: 10, windowMs: MINUTE },
  { bucket: "admin", prefix: "/api/admin/", keyBy: "uid", limit: 120, windowMs: MINUTE },
  { bucket: "account", prefix: "/api/character/", keyBy: "uid", limit: 30, windowMs: MINUTE },
  { bucket: "account", prefix: "/api/user/", keyBy: "uid", limit: 30, windowMs: MINUTE },
  // 전투/자모 — 일필휘지전은 답변 간격이 최소 0.7초라 분당 최대 ~85회, 먹물 알갱이 연속 처치까지 고려.
  { bucket: "gameplay", prefix: "/api/", keyBy: "uid", limit: 150, windowMs: MINUTE },
];

// 토큰 없이 들어온 요청(어차피 각 라우트가 401로 거절)이 401 응답을 무한히 뽑아내지 못하게 하는 상한.
// 정상 클라이언트는 이 경로를 타지 않으므로 NAT 공유를 걱정할 필요가 없다.
export const ANONYMOUS_RATE_LIMIT: RateLimitRule = { limit: 300, windowMs: MINUTE };

export function findRouteRateLimit(pathname: string): RouteRateLimit | null {
  return ROUTE_RATE_LIMITS.find((rule) => pathname.startsWith(rule.prefix)) ?? null;
}

// Firebase ID 토큰(JWT)의 payload에서 uid만 꺼낸다 — 서명은 검증하지 않는다. 미들웨어(edge
// 런타임)에선 firebase-admin을 쓸 수 없어서인데, 이래도 안전한 이유: uid를 위조한 토큰은 제한
// 키만 바꿀 뿐 라우트의 verifyIdToken()에서 401로 거절돼 Firestore 작업까지 가지 못한다. 실제로
// 작업이 일어나는 요청은 서명이 맞는 진짜 uid 키로만 집계된다.
export function uidFromBearerToken(authorization: string | null): string | null {
  if (!authorization?.startsWith("Bearer ")) return null;
  const parts = authorization.slice(7).split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { user_id?: unknown; sub?: unknown };
    const uid = payload.user_id ?? payload.sub;
    return typeof uid === "string" && uid.length > 0 && uid.length <= 128 ? uid : null;
  } catch {
    return null;
  }
}

// App Hosting(Cloud Run) 앞단이 붙여주는 X-Forwarded-For의 첫 값 — 클라이언트가 임의로 앞에 값을
// 끼워 넣을 수 있어 완벽한 식별자는 아니다(로그인 전 공개 API에만 쓰는 이유).
export function clientIpFromHeaders(forwardedFor: string | null, realIp: string | null): string {
  return forwardedFor?.split(",")[0]?.trim() || realIp || "unknown";
}
