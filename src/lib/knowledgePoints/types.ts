/**
 * 素材库（KnowledgePoint）类型定义。
 *
 * 一个素材库条目 = 一个知识点包，字段分三组：
 * - A 用户看到组：title/tagline/difficulty/category/estimatedMinutes（省注意力）
 * - B 教学组：contentSeed 人工打磨的教学种子（LLM 只做七阶段适配，不再凭空编）+ homework.task + nextPointId
 * - C 判分组：homework.example 正确样例 + homework.commonMistakes 常见错误 + homework.elements 判分要素
 *   （example/commonMistakes 是判分的「裁判手册」——判分 LLM 据此对照，不再凭感觉）
 *
 * 每个条目入库前必须过 Quality Gate：
 *   example 喂给判分 → 全部要素命中；每个 commonMistake 喂给判分 → 全部要素遗漏。
 */

import type { HomeworkElement } from "../teachingAgent/types";

/** 难度：1=零基础 / 2=有基础 / 3=进阶 */
export type PointDifficulty = 1 | 2 | 3;

/** 作业定义：任务 + 判分锚点（样例/常见错误/要素清单） */
export interface PointHomework {
  /** 动手任务：交付物要求（用户看到 & 生成课程时用） */
  task: string;
  /** ✅ 正确样例：人工审核过的、命中全部要素的优秀交付物 */
  example: string;
  /** ❌ 常见错误：2~3 个真实翻车案例（判分时作为「别踩雷」参照） */
  commonMistakes: string[];
  /** 判分要素清单（复用 teachingAgent.HomeworkElement 格式） */
  elements: HomeworkElement[];
}

/** 素材库条目 = 一个知识点包 */
export interface KnowledgePoint {
  /** 稳定 id，如 vibe-awake-1 */
  id: string;
  /** 标题（短） */
  title: string;
  /** 一句话「学完你能做出什么」，不含术语 */
  tagline: string;
  /** 难度 1|2|3 */
  difficulty: PointDifficulty;
  /** 场景分类：写周报 / 做小工具 / 学提示词… */
  category: string;
  /** 预计时长（适配 25 分钟番茄钟，学 + 做合计 ≤25） */
  estimatedMinutes: number;
  /** 人工打磨的教学种子内容——LLM 只做「适配成七阶段」，不再凭空编 */
  contentSeed: string;
  /** 作业（任务 + 判分锚点） */
  homework: PointHomework;
  /** 下一课 id，null 表示当前是最后一课（形成 3-5 课路径） */
  nextPointId: string | null;
}
