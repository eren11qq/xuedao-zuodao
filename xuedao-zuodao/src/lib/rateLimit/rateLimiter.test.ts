/**
 * InMemoryRateLimiter 单测（P1：此前零测试）。
 *
 * 语义（见 rateLimiter.ts 头注释）：
 * - 固定窗口计数：同一 windowMs 内最多放行 limit 个请求，第 limit+1 个拒绝
 * - 新窗口（首请求或上一窗口过期）重置计数
 * - 不同 key 独立计数
 * - 超限后保持计数不变（窗口内持续拒绝，不因重复请求滚出窗口）
 * - sweepExpired：Map 规模 ≥ SWEEP_THRESHOLD(10_000) 时，新建窗口顺带清扫过期键
 *
 * 时间用 fake timers 控制 Date.now()，测试不依赖真实时钟。
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "./rateLimiter";

const LIMITER_SWEEP_THRESHOLD = 10_000;

afterEach(() => {
  vi.useRealTimers();
});

/** 推进当前时间（ms），等价于 fixture 时间轴上的「等待」 */
function advance(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

describe("InMemoryRateLimiter 窗口计数", () => {
  it("窗口内第 limit 个放行、第 limit+1 个拒绝（limit=3）", () => {
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:1", 60_000, 3)).toBe(true); // 1
    expect(limiter.hit("ip:1", 60_000, 3)).toBe(true); // 2
    expect(limiter.hit("ip:1", 60_000, 3)).toBe(true); // 3 = limit，放行
    expect(limiter.hit("ip:1", 60_000, 3)).toBe(false); // 4 超限
  });

  it("limit=1：窗口内仅第 1 个放行，其余拒绝", () => {
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:1", 60_000, 1)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 1)).toBe(false);
    expect(limiter.hit("ip:1", 60_000, 1)).toBe(false);
  });

  it("窗口过期后重置计数，重新放行", () => {
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(false); // 窗口内已满

    advance(60_001); // 下一窗口
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
  });

  it("窗口未过期时不重置计数（跨多次调用仍累计）", () => {
    const limiter = new InMemoryRateLimiter();
    advance(10_000); // 窗口内
    limiter.hit("ip:1", 60_000, 5);
    advance(20_000); // 仍在窗口内
    expect(limiter.hit("ip:1", 60_000, 5)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 5)).toBe(true);
    limiter.hit("ip:1", 60_000, 5);
    expect(limiter.hit("ip:1", 60_000, 5)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 5)).toBe(false); // 第 6 个超限
  });
});

describe("InMemoryRateLimiter 键隔离", () => {
  it("不同 key 独立计数（ip 不同互不影响）", () => {
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:a", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:a", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:a", 60_000, 2)).toBe(false); // a 超限

    expect(limiter.hit("ip:b", 60_000, 2)).toBe(true); // b 不受影响
    expect(limiter.hit("ip:b", 60_000, 2)).toBe(true);
  });

  it("同一 key 共用 bucket：窗口长度由首次调用决定，后续参数不改变窗口", () => {
    // bucket 记录首次创建的 windowMs；过期判定只读 bucket.windowMs，
    // 因此同 key 换 windowMs 参数不会重置计数，也不会延长窗口。
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 2)).toBe(false); // 短窗口超限

    // 同 key 以更长 windowMs 再调：仍命中原 bucket，继续拒绝
    expect(limiter.hit("ip:1", 60_000_000, 2)).toBe(false);
    // 等到原窗口（60s）过期后，同 key 才可重建窗口
    advance(60_001);
    expect(limiter.hit("ip:1", 60_000_000, 2)).toBe(true);
  });
});

describe("InMemoryRateLimiter 边界与清理", () => {
  it("limit=0：首个请求经新窗口创建仍放行（现状边界，注释文档化）", () => {
    // hit 的新窗口分支无条件记 count=1 并返回 true，limit 只在已有窗口时检查。
    // 生产调用 limit 恒为正数；此处文档化现状，不改变既有行为（P1 只补测试）。
    const limiter = new InMemoryRateLimiter();
    expect(limiter.hit("ip:1", 60_000, 0)).toBe(true);
    expect(limiter.hit("ip:1", 60_000, 0)).toBe(false); // count=1 ≥ limit=0
  });

  it("超限后计数不增长：新窗口到来前保持拒绝", () => {
    const limiter = new InMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      expect(limiter.hit("ip:1", 60_000, 5)).toBe(i < 5);
    }
    // 超限后继续 hit 仍是 false（count 未滚出窗口）
    expect(limiter.hit("ip:1", 60_000, 5)).toBe(false);
  });

  it("sweepExpired：Map 达到阈值后，窗口过期键被清扫（重建窗口继续放行）", () => {
    const limiter = new InMemoryRateLimiter();
    // 达到清扫阈值：10_000+ 个不同键各建一个窗口
    for (let i = 0; i <= LIMITER_SWEEP_THRESHOLD; i += 1) {
      limiter.hit(`ip:sweep-${i}`, 60_000, 3);
    }
    // 全部窗口过期：建键时写的时间戳 vs 当前时间 ≥ windowMs
    advance(60_001);
    // 已有 key 重建窗口（放行）→ 触发清扫
    expect(limiter.hit("ip:sweep-0", 60_000, 3)).toBe(true);
    // 清扫后 Map 缩小：再触发一次 hit（新键）不抛错，且计数正常
    expect(limiter.hit("ip:sweep-new", 60_000, 3)).toBe(true);
  });
});