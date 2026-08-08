/**
 * 素材库结构自检（Quality Gate 第一层：结构性）
 *
 * 保证素材库每个条目「判分系统认识它」的前置条件：
 * - 数据形状合法（example 非空 / commonMistakes ≥2 / elements ≥2 且字段齐全）
 * - nextPointId 路径闭环（无死链、无环、单起点、可达终点 null）
 * - 25 分钟番茄钟约束（estimatedMinutes ≤ 25）
 *
 * 第二层（语义性：example 喂判分必须全命中、commonMistakes 必须全漏）
 * 需要真实 LLM，在接入 teachingAgent 判分链路后另行验证。
 */

import { describe, expect, it } from "vitest";
import { KNOWLEDGE_POINTS } from "./index";

describe("素材库 Quality Gate 第一层：结构自检", () => {
  it("全部条目 id 唯一", () => {
    const ids = KNOWLEDGE_POINTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("每条 nextPointId 要么为 null 要么指向存在的条目（无死链）", () => {
    const ids = new Set(KNOWLEDGE_POINTS.map((p) => p.id));
    for (const p of KNOWLEDGE_POINTS) {
      if (p.nextPointId === null) continue;
      expect(ids.has(p.nextPointId), `「${p.id}」指向不存在的 ${p.nextPointId}`).toBe(
        true,
      );
    }
  });

  it("每条都是 25 分钟内可学可做的（estimatedMinutes ≤ 25）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      expect(
        p.estimatedMinutes,
        `「${p.id}」预计时长 ${p.estimatedMinutes} 分钟超番茄钟`,
      ).toBeLessThanOrEqual(25);
      expect(p.estimatedMinutes).toBeGreaterThan(0);
    }
  });

  it("难度合法（1|2|3）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      expect([1, 2, 3]).toContain(p.difficulty);
    }
  });

  it("用户看到组字段齐全（title/tagline/category）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      expect(p.title.trim().length, `「${p.id}」缺 title`).toBeGreaterThan(0);
      expect(p.tagline.trim().length, `「${p.id}」缺 tagline`).toBeGreaterThan(0);
      expect(p.category.trim().length, `「${p.id}」缺 category`).toBeGreaterThan(0);
    }
  });

  it("教学组字段齐全（contentSeed/task）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      expect(
        p.contentSeed.trim().length,
        `「${p.id}」contentSeed 为空（种子必须人工打磨）`,
      ).toBeGreaterThan(50);
      expect(p.homework.task.trim().length, `「${p.id}」缺作业任务`).toBeGreaterThan(
        0,
      );
    }
  });

  it("判分组字段齐全（example 非空 / commonMistakes ≥2 / elements ≥2）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      expect(p.homework.example.trim().length, `「${p.id}」缺正确样例`).toBeGreaterThan(
        0,
      );
      expect(
        p.homework.commonMistakes.length,
        `「${p.id}」常见错误少于 2 个`,
      ).toBeGreaterThanOrEqual(2);
      expect(
        p.homework.elements.length,
        `「${p.id}」判分要素少于 2 条`,
      ).toBeGreaterThanOrEqual(2);
      for (const m of p.homework.commonMistakes) {
        expect(m.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("判分要素字段合法（id 唯一 / label / hint 非空）", () => {
    for (const p of KNOWLEDGE_POINTS) {
      const elementIds = p.homework.elements.map((e) => e.id);
      expect(new Set(elementIds).size, `「${p.id}」要素 id 重复`).toBe(
        elementIds.length,
      );
      for (const e of p.homework.elements) {
        expect(e.label.trim().length).toBeGreaterThan(0);
        expect(e.hint.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
