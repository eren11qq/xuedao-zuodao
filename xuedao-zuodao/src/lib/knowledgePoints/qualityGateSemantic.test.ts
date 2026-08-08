/**
 * 素材库 Quality Gate 第二层：语义性（需要真实 LLM）
 *
 * 第一层（结构自检 qualityGate.test.ts）保证数据形状合法；这一层保证「判分系统认识每个条目」：
 * - ① 把 example（正确样例）喂给判分 → 必须全部要素命中
 * - ② 把每个 commonMistake（常见错误）喂给判分 → 必须全部要素遗漏
 * - 两项都过 → 条目合格入库；任一不过 → 要素/样例/错误定义不清，返工重写。
 *
 * 触发方式：配置 LLM_API_KEY（任一 OpenAI 兼容服务商）后跑 `npm run quality:semantic`
 * （入库前人工执行）。未配置 key 时整体跳过（describe.skipIf），不阻塞日常 test。
 *
 * 注意：本文件直接调 OpenAI 兼容 HTTP API（不 import server-only 的 openaiCompat.ts），
 * 保证在 vitest / 独立脚本环境可运行。
 */

import { describe, expect, it } from "vitest";
import { KNOWLEDGE_POINTS } from "./index";
import { checkHomework, generateLessonFromPoint } from "../teachingAgent";
import type { LLMLike } from "../teachingAgent/types";

/** 是否配置了任意服务商 key（语义门的前置条件，兼容旧名 XIAOMI_API_KEY） */
const hasKey = Boolean(
  (process.env.LLM_API_KEY ?? process.env.XIAOMI_API_KEY)?.trim(),
);

const LLM_BASE_URL = (
  process.env.LLM_BASE_URL ?? "https://api.xiaomimimo.com/v1"
).replace(/\/+$/, "");

/** 语义门专用 LLM：与 openaiCompat.ts 相同的 OpenAI 兼容协议，独立实现避免 server-only 依赖 */
function createQualityLLM(): LLMLike {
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
        throw new Error(`LLM 上游返回 ${res.status}，无法执行语义自检。`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error("LLM 返回为空，无法执行语义自检。");
      return text;
    },
  };
}

describe.skipIf(!hasKey)(
  "素材库 Quality Gate 第二层：语义自检（需 LLM_API_KEY）",
  () => {
    const llm = createQualityLLM();

    it(
      "① 全部条目：example（正确样例）喂判分 → 必须全部要素命中",
      async () => {
        const failures: string[] = [];
        for (const point of KNOWLEDGE_POINTS) {
          const lesson = await generateLessonFromPoint(point.id, llm);
          const check = await checkHomework(
            lesson,
            point.homework.example,
            llm,
          );
          const missed = check.results
            .filter((r) => !r.hit)
            .map((r) => r.element.label);
          if (missed.length > 0) {
            failures.push(
              `「${point.id}」的 example 被判分遗漏：${missed.join("、")}`,
            );
          }
        }
        expect(failures, failures.join("\n")).toEqual([]);
      },
      900_000,
    );

    it(
      "② 全部条目：每个 commonMistake（常见错误）喂判分 → 必须全部要素遗漏",
      async () => {
        const failures: string[] = [];
        for (const point of KNOWLEDGE_POINTS) {
          const lesson = await generateLessonFromPoint(point.id, llm);
          for (const mistake of point.homework.commonMistakes) {
            const check = await checkHomework(lesson, mistake, llm);
            const hit = check.results
              .filter((r) => r.hit)
              .map((r) => r.element.label);
            if (hit.length > 0) {
              failures.push(
                `「${point.id}」的常见错误「${mistake.slice(0, 24)}…」被判分命中：${hit.join("、")}`,
              );
            }
          }
        }
        expect(failures, failures.join("\n")).toEqual([]);
      },
      1_800_000,
    );
  },
);
