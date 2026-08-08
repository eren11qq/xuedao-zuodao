/**
 * 付费 LLM 路由接入限流（生产真实生效）。
 *
 * - 限流同时挂在 dev 代理（src/proxy.ts）与各 route handler：策略常量与本实例
 *   单一来源，两处共用同一个 InMemoryRateLimiter，避免 dev 下重复计数。
 * - 单实例内存固定窗口：仅适用于 next start 单进程（多副本部署需换共享存储）。
 * - 路由 handler 入口调用 enforceRateLimit(request, pathname)：超限返回 429，
 *   放行返回 null。
 */

import { NextResponse } from "next/server";
import { InMemoryRateLimiter } from "./rateLimiter";

/** 固定窗口限流策略 */
export interface RateLimitPolicy {
  windowMs: number;
  limit: number;
}

/** 限流策略：demo 单次最多 3 次 LLM 调用、成本最高，限额明显严于其他路由 */
export const RATE_LIMIT_POLICIES: Record<string, RateLimitPolicy> = {
  "/api/demo": { windowMs: 60_000, limit: 10 },
  // 其余 /api 路由默认额度
  default: { windowMs: 60_000, limit: 30 },
};

/** 单实例内存限流器：proxy 与各 route handler 共用同一实例 */
export const rateLimiter = new InMemoryRateLimiter();

function isDemoRoute(pathname: string): boolean {
  return pathname === "/api/demo" || pathname.startsWith("/api/demo/");
}

/** 按路由解析限流策略（demo 严于默认） */
export function resolveRateLimitPolicy(pathname: string): RateLimitPolicy {
  return isDemoRoute(pathname)
    ? RATE_LIMIT_POLICIES["/api/demo"]
    : RATE_LIMIT_POLICIES["default"];
}

/**
 * 取客户端 IP：优先 x-forwarded-for 首个值（Node 服务端会自动用
 * socket.remoteAddress 回填）；都没有则视为同一匿名来源。
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) {
    return first;
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

/**
 * 路由入口限流：key = `${ip}:${pathname}` 固定窗口计数。
 * @returns 超限时返回 429 响应（含 Retry-After）；放行时返回 null。
 */
export function enforceRateLimit(
  request: Request,
  pathname: string,
): NextResponse | null {
  const policy = resolveRateLimitPolicy(pathname);
  const key = `${getClientIp(request)}:${pathname}`;
  if (rateLimiter.hit(key, policy.windowMs, policy.limit)) {
    return null;
  }
  return NextResponse.json(
    {
      error: {
        code: "RATE_LIMITED",
        message: "请求过于频繁，请稍后再试。",
      },
    },
    {
      status: 429,
      headers: {
        // 固定窗口：让客户端至少等整个窗口结束后再重试
        "Retry-After": String(Math.ceil(policy.windowMs / 1000)),
      },
    },
  );
}
