/**
 * 单实例 IP 限流器（内存固定窗口）。
 *
 * - 计数存在进程内 Map，仅对单个 Node 进程有效，即 `next start`
 *   （Node 单实例）部署形态。
 * - 多副本部署时计数不共享，需另换共享存储的实现（本项目未包含）。
 */

/** 单个窗口的计数状态 */
interface WindowBucket {
  /** 当前窗口起始时间戳（毫秒） */
  windowStart: number;
  /** 当前窗口内已计数的请求数 */
  count: number;
  /** 该键的窗口长度（毫秒），用于过期清扫 */
  windowMs: number;
}

/**
 * 内存版限流器：固定窗口计数（简化滑动窗口）。
 *
 * 单实例语义：状态仅存于当前进程内存。
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, WindowBucket>();

  /** Map 达到该规模后，新建窗口时顺带清扫过期键，防止内存无限增长 */
  private static readonly SWEEP_THRESHOLD = 10_000;

  /**
   * 记录一次请求并返回是否放行。
   * @param key 限流键（如 `${ip}:${路由}`）
   * @param windowMs 固定窗口长度（毫秒）
   * @param limit 窗口内允许的最大请求数
   * @returns true 表示未超限，放行；false 表示超限，应返回 429
   */
  hit(key: string, windowMs: number, limit: number): boolean {
    const now = Date.now();
    const bucket = this.buckets.get(key);

    if (!bucket || now - bucket.windowStart >= bucket.windowMs) {
      // 新窗口（或上一窗口已过期）：重置计数
      this.buckets.set(key, { windowStart: now, count: 1, windowMs });
      this.sweepExpired(now);
      return true;
    }

    if (bucket.count >= limit) {
      // 超限：保持计数不变，仅拒绝放行
      return false;
    }

    bucket.count += 1;
    return true;
  }

  /** 清扫已过期的键（仅在 Map 规模超过阈值时触发，摊薄成本） */
  private sweepExpired(now: number): void {
    if (this.buckets.size < InMemoryRateLimiter.SWEEP_THRESHOLD) {
      return;
    }
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.windowStart >= bucket.windowMs) {
        this.buckets.delete(key);
      }
    }
  }
}
