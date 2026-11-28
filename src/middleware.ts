import { NextResponse, type NextRequest } from "next/server";
import {
  ANONYMOUS_RATE_LIMIT,
  FixedWindowLimiter,
  clientIpFromHeaders,
  findRouteRateLimit,
  uidFromBearerToken,
  type RateLimitRule,
} from "@/lib/rateLimit";

// 모든 /api/* 요청에 호출 횟수 제한을 건다(src/lib/rateLimit.ts 참고). 인스턴스 메모리 기반이라
// 서버가 재시작되거나 인스턴스가 늘어나면 카운터가 따로 돈다 — 1차 방어선.
const limiter = new FixedWindowLimiter();

function tooManyRequests(retryAfterMs: number) {
  return NextResponse.json(
    { error: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요." },
    { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))) } }
  );
}

export function middleware(req: NextRequest) {
  const rule = findRouteRateLimit(req.nextUrl.pathname);
  if (!rule) return NextResponse.next();

  const ip = clientIpFromHeaders(req.headers.get("x-forwarded-for"), req.headers.get("x-real-ip"));
  let key: string;
  let effectiveRule: RateLimitRule = rule;
  if (rule.keyBy === "ip") {
    key = `${rule.bucket}:ip:${ip}`;
  } else {
    const uid = uidFromBearerToken(req.headers.get("authorization"));
    if (uid) {
      key = `${rule.bucket}:uid:${uid}`;
    } else {
      key = `anonymous:ip:${ip}`;
      effectiveRule = ANONYMOUS_RATE_LIMIT;
    }
  }

  const decision = limiter.check(key, effectiveRule, Date.now());
  return decision.allowed ? NextResponse.next() : tooManyRequests(decision.retryAfterMs);
}

export const config = {
  matcher: "/api/:path*",
};
