/**
 * 教学方式验证（ticket：配置 LLM 前的教学法契约检查）
 *
 * 在正式接入判分/课程生产之前，先确认大模型确实按我们「预先设定的教学方式」产出：
 * - ① 七阶段结构契约：phases 严格按固定 id/title/purpose（PHASE_SPECS），顺序一致、每阶段有要点
 * - ② 数据来源契约：作业/判分要素/正确样例一律来自素材库，不被 LLM 改写
 *
 * 触发方式：配置 LLM_API_KEY（任一 OpenAI 兼容服务商）后跑 `npm run teaching:verify`。
 * 未配置 key 时整体跳过（describe.skipIf），不阻塞日常 test。
 *
 * 注意：本文件直接调 OpenAI 兼容 HTTP API（不 import server-only 的 openaiCompat.ts）。
 */

import { describe, expect, it } from "vitest";
import { PHASE_SPECS, generateLessonFromPoint } from "./index";
import { KNOWLEDGE_POINTS } from "../knowledgePoints";
import type { LLMLike } from "./types";

/** 是否配置了任意服务商 key（教学方式验证的前置条件，兼容旧名 XIAOMI_API_KEY） */
const hasKey = Boolean(
  (process.env.LLM_API_KEY ?? process.env.XIAOMI_API_KEY)?.trim(),
);

const LLM_BASE_URL = (
  process.env.LLM_BASE_URL ?? "https://api.xiaomimimo.com/v1"
).replace(/\/+$/, "");

/** 验证专用 LLM：与 openaiCompat.ts 相同的 OpenAI 兼容协议，独立实现避免 server-only 依赖 */
function createVerificationLLM(): LLMLike {
  return {
    async complete(prompt: string): Promise<string> {
      const apiKey = (process.env.LLM_API_KEY ?? process.env.XIAOMI_API_KEY)!;
      const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: process.env.LLM_MODEL ?? process.env.MIMO_MODEL ?? "mimo-v2-flash",
          messages: [{ role: "user", content: prompt }],
          stream: false,
          temperature: 0.7,
        }),
      });
      if (!res.ok) {
        throw new Error(`LLM 上游返回 ${res.status}，无法执行教学方式验证。`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error("LLM 返回为空，无法执行教学方式验证。");
      return text;
    },
  };
}

describe.skipIf(!hasKey)("教学方式验证（需 LLM_API_KEY）", () => {
  const llm = createVerificationLLM();

  it(
    "① 七阶段结构契约：固定 id/title/purpose、顺序一致、每阶段有要点",
    async () => {
      const expectedIds = PHASE_SPECS.map((p) => p.id);
      const failures: string[] = [];
      for (const point of KNOWLEDGE_POINTS) {
        const lesson = await generateLessonFromPoint(point.id, llm);
        const actualIds = lesson.phases?.map((p) => p.id) ?? [];
        if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
          failures.push(`「${point.id}」阶段 id 不符：${actualIds.join(",")}`);
          continue;
        }
        for (let i = 0; i < PHASE_SPECS.length; i++) {
          const spec = PHASE_SPECS[i]!;
          const phase = lesson.phases![i]!;
          if (phase.title !== spec.title) {
            failures.push(
              `「${point.id}」阶段 ${spec.id} 标题被改写：${phase.title}`,
            );
          }
          if (phase.purpose !== spec.purpose) {
            failures.push(`「${point.id}」阶段 ${spec.id} 目的被改写`);
          }
          if (phase.bullets.length === 0) {
            failures.push(`「${point.id}」阶段 ${spec.id} 无要点`);
          }
        }
      }
      expect(failures, failures.join("\n")).toEqual([]);
    },
    1_800_000,
  );

  it(
    "② 数据来源契约：作业/判分要素/正确样例一律来自素材库，不被 LLM 改写",
    async () => {
      const failures: string[] = [];
      for (const point of KNOWLEDGE_POINTS) {
        const lesson = await generateLessonFromPoint(point.id, llm);
        if (lesson.homework !== point.homework.task) {
          failures.push(`「${point.id}」作业任务被 LLM 改写`);
        }
        const actualElementIds = lesson.elements
          .map((e) => e.id)
          .join(",");
        const expectedElementIds = point.homework.elements
          .map((e) => e.id)
          .join(",");
        if (actualElementIds !== expectedElementIds) {
          failures.push(
            `「${point.id}」判分要素被改写：${actualElementIds}`,
          );
        }
        if (lesson.example !== point.homework.example) {
          failures.push(`「${point.id}」正确样例被改写`);
        }
        if (JSON.stringify(lesson.commonMistakes) !== JSON.stringify(point.homework.commonMistakes)) {
          failures.push(`「${point.id}」常见错误被改写`);
        }
      }
      expect(failures, failures.join("\n")).toEqual([]);
    },
    1_800_000,
  );
});
