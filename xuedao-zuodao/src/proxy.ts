/**
 * 付费 LLM 路由按 IP 固定窗口限流（仅拦截 /api/*）。
 *
 * 版本说明（重要，见 node_modules/next/dist/docs/01-app/03-api-reference/
 * 03-file-conventions/proxy.md）：
 * - 本项目 Next.js 为 v16，middleware 约定已被重命名并废弃为 proxy：
 *   文件名须为 proxy.ts、导出函数名为 proxy；middleware.ts 虽仍可用但会在
 *   构建期触发弃用警告，故本文件采用新版约定。
 * - v16 起 Proxy 默认运行在 Node.js 运行时（在 proxy 文件里设置 runtime
 *   配置会直接抛错），与内存限流器的单实例语义匹配：`next start` 单进程下
 *   按预期生效。
 * - matcher 只匹配 /api/:path*，静态资源（_next/static、public 等）不经过本逻辑。
 * - 开发环境与生产行为保持一致（不做放行分支），dev 下同样可见限流效果。
 */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  getClientIp,
  rateLimiter,
  resolveRateLimitPolicy,
} from "@/lib/rateLimit/withRateLimit";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const policy = resolveRateLimitPolicy(pathname);

  const key = `${getClientIp(request)}:${pathname}`;
  if (!rateLimiter.hit(key, policy.windowMs, policy.limit)) {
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

  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
