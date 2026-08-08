/**
 * 间隔复习·遗忘曲线纯函数（ticket-15，参考 keating engagement.ts）
 *
 * 基于艾宾浩斯遗忘曲线：
 *   retention(mastery, daysSince) = mastery × e^(−t / (halfLife × masteryFactor))
 * 其中 masteryFactor = 0.5 + mastery×1.5（0.5~2.0）：掌握度越高，半衰期越长、衰减越慢。
 *
 * 纯函数、零依赖、无 IO——便于直接单元测试，也便于 UI 层计算
 * 「该复习了」/「待复习 N」。
 */

const MS_PER_DAY = 86_400_000;
const DEFAULT_HALF_LIFE_DAYS = 7;
const DEFAULT_DUE_THRESHOLD = 0.5;

/** 掌握度因子 0.5 ~ 2.0：掌握度越高，半衰期越长、衰减越慢 */
function masteryFactorOf(mastery01: number): number {
  return 0.5 + mastery01 * 1.5;
}

/** 有效半衰期（天数）：基础半衰期 × 掌握度因子 */
function effectiveHalfLifeOf(halfLifeDays: number, mastery01: number): number {
  return halfLifeDays * masteryFactorOf(mastery01);
}

/**
 * 估算下次复习时间（返回 ISO 字符串）。
 * 掌握度越高，间隔越远；mastery 低于阈值时立即复习。
 * @param mastery 上次掌握度 0~100
 * @param lastSeenISO 上次学习时间（ISO 字符串）
 * @param halfLifeDays 基础半衰期（默认 7 天）
 * @param dueThreshold 到期阈值（保留度低于此值即该复习，默认 0.5）
 * @param now 参考当前时间（默认 new Date()，可注入以便测试）
 */
export function estimateNextReview(
  mastery: number,
  lastSeenISO: string,
  halfLifeDays = DEFAULT_HALF_LIFE_DAYS,
  dueThreshold = DEFAULT_DUE_THRESHOLD,
  now: Date = new Date(),
): string {
  const safeHalfLife =
    Number.isFinite(halfLifeDays) && halfLifeDays > 0
      ? halfLifeDays
      : DEFAULT_HALF_LIFE_DAYS;
  const safeDueThreshold =
    Number.isFinite(dueThreshold) && dueThreshold > 0
      ? dueThreshold
      : DEFAULT_DUE_THRESHOLD;
  const m = Math.max(0, Math.min(1, mastery / 100));
  const lastSeenMs = new Date(lastSeenISO).getTime();
  if (!Number.isFinite(lastSeenMs)) return now.toISOString();
  if (m < safeDueThreshold) return now.toISOString();

  const effectiveHalfLife = effectiveHalfLifeOf(safeHalfLife, m);
  const daysUntilDue =
    (-effectiveHalfLife * Math.log(safeDueThreshold / m)) / Math.LN2;
  return new Date(lastSeenMs + daysUntilDue * MS_PER_DAY).toISOString();
}

