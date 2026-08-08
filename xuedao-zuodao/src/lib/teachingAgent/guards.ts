/**
 * 结构守卫纯函数（路由入参收敛）
 *
 * isLesson：check/migration 两路由共用的 lesson 最小结构校验。
 * 以判分侧逐项校验（elements 每项的 id/label/hint 均须为字符串）为基准，
 * 迁移侧对齐同一定义，消除两处严格度不一致。
 *
 * 纯函数、零依赖、无 IO：客户端（page.tsx）与服务端（API Routes）均可安全引用。
 */

import type { Lesson } from "./types";

/** 最小结构校验：只放行具备判分必需字段的 lesson */
export function isLesson(value: unknown): value is Lesson {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.title === "string" &&
    typeof v.homework === "string" &&
    typeof v.topic === "string" &&
    v.topic.trim() !== "" &&
    Array.isArray(v.elements) &&
    v.elements.every(
      (e) =>
        typeof e === "object" &&
        e !== null &&
        typeof (e as { id?: unknown }).id === "string" &&
        typeof (e as { label?: unknown }).label === "string" &&
        typeof (e as { hint?: unknown }).hint === "string",
    )
  );
}
