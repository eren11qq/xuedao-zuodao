/**
 * 素材库统一出口（vibe-vibe 基础篇分段）
 *
 * 由 6 个并行 agent 把 vibe-vibe 基础篇拆成 20 个知识点包（KnowledgePoint），
 * 每包 = 25 分钟内可学 + 可动手完成一个交付物，nextPointId 串成一条学习路径：
 *   vibe-start → vibe-awake-1..3 → vibe-mindset-1..3 → vibe-tech-1..4
 *   → vibe-practice-1..4 → vibe-adv-1..3 → vibe-launch-1..2 → null
 *
 * 调用方（generateLessonFromPoint / 首页卡片 / 判分注入）只应通过本模块访问素材库。
 */

import type { KnowledgePoint } from "./types";
import { PREFACE_AWAKENING_POINTS } from "./seeds/vibe-basic-preface-awakening";
import { MINDSET_POINTS } from "./seeds/vibe-basic-mindset";
import { TECHNIQUE_POINTS } from "./seeds/vibe-basic-technique";
import { PRACTICE_POINTS } from "./seeds/vibe-basic-practice";
import { ADVANCED_POINTS } from "./seeds/vibe-basic-advanced";
import { LAUNCH_POINTS } from "./seeds/vibe-basic-launch";

export type { KnowledgePoint } from "./types";
export type { PointDifficulty, PointHomework } from "./types";

/** 全部素材库条目（按学习路径顺序） */
export const KNOWLEDGE_POINTS: KnowledgePoint[] = [
  ...PREFACE_AWAKENING_POINTS,
  ...MINDSET_POINTS,
  ...TECHNIQUE_POINTS,
  ...PRACTICE_POINTS,
  ...ADVANCED_POINTS,
  ...LAUNCH_POINTS,
];

/** id → 条目 索引（模块级常量，只读） */
const BY_ID = new Map(KNOWLEDGE_POINTS.map((p) => [p.id, p]));

/** 按 id 取条目；不存在返回 null */
export function getPointById(id: string): KnowledgePoint | null {
  return BY_ID.get(id) ?? null;
}

/** 按学习路径顺序列出全部条目（首页卡片列表直接消费） */
export function listPoints(): KnowledgePoint[] {
  return KNOWLEDGE_POINTS;
}
