/**
 * 掌握度分级纯函数（ticket-16，参考 keating mastery.ts）
 *
 * 把判分完成度（0~100 百分比）映射为五级称号，让学习者的进步有故事感：
 *   novice → beginner → competent → proficient → expert
 * 阈值（对齐 keating classifyLevel）：≥90 expert / ≥70 proficient /
 * ≥50 competent / ≥30 beginner / 其余 novice。
 *
 * 纯函数、零依赖、无 IO——便于单元测试与 UI 直接使用。
 */

/** 五种掌握度级别（与 keating mastery.ts 相同枚举）——单一类型源在 ./types.ts */
import type { MasteryLevel } from "./types";
export type { MasteryLevel };

/** 中文称号映射 */
export const LEVEL_LABELS_CN: Record<MasteryLevel, string> = {
  novice: "初窥门径",
  beginner: "渐入佳境",
  competent: "胸有成竹",
  proficient: "融会贯通",
  expert: "出神入化",
};

/**
 * 由完成度（0~100）判定级别。
 * 阈值：≥90 expert / ≥70 proficient / ≥50 competent / ≥30 beginner / 其余 novice。
 */
export function classifyMasteryLevel(mastery: number): MasteryLevel {
  // 防御：NaN/±Infinity 等非有限数统一按最低档处理，避免静默落入错误级别
  if (!Number.isFinite(mastery)) return "novice";
  const m = Math.max(0, Math.min(100, mastery));
  if (m >= 90) return "expert";
  if (m >= 70) return "proficient";
  if (m >= 50) return "competent";
  if (m >= 30) return "beginner";
  return "novice";
}

/** 由完成度（0~100）直接取中文称号（classifyMasteryLevel + LEVEL_LABELS_CN 的组合便捷入口） */
export function masteryLevelLabel(mastery: number): string {
  return LEVEL_LABELS_CN[classifyMasteryLevel(mastery)];
}

