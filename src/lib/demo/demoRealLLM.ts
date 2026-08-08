/**
 * 浏览器演示用的「真实 LLM」适配器（无 key 时降级 fake，见 ./llm.ts）
 *
 * 背景（否则会崩 client 打包）：teachingAgent 同时被首页（"use client"）
 * 与各 API Route 引用，因此本目录下的模块不能 import "server-only"。
 * 这里按 openaiCompat.ts 的同一调用形状，在运行期读 env 并做一次
 * OpenAI 兼容 chat/completions（同样 60s 超时、Bearer 鉴权、stream:false），
 * 但**只在服务端执行**（typeof window === "undefined" 守卫）：
 * - 浏览器打包/执行该文件不抛错、不读任何密钥（密钥仅存活于服务端 env）；
 * - 服务端 + 已配置 key → 返回真实 LLM；否则 → 返回 null（调用方回落 fake）。
 *
 * 判分弱化保证：demo 判分走「正确样例全命中」快速路径不真调；唯一的真实调用
 * 是课程生成（generateLessonFromPoint），其内部 try/catch → contentSeed 兜底。
 * 这里再把任何失败归化为非法 JSON「{}」，确保 runDemoFromPoint 永不因 LLM 抛错
 * 而 500（HTTP 层 500 门槛被锁死）。
 */

import type { LLMLike } from "../teachingAgent/types";

/** 旧配置（仅设 XIAOMI_API_KEY 时）的兼容 endpoint 与默认模型（与 openaiCompat 一致） */
const MIMO_LEGACY_BASE_URL = "https://api.xiaomimimo.com/v1";

/** 请求超时：教学/判分是长指令，给 60s（与 openaiCompat 一致） */
const REQUEST_TIMEOUT_MS = 60_000;

/** 是否运行在服务端（Node 运行时）：演示真实 LLM 只在服务端可用 */
function isServerRuntime(): boolean {
  return typeof window === "undefined";
}

/** 从 env 解析服务商配置（key/base/model，均兼容旧名，与 openaiCompat 一致） */
function resolveConfig(): { apiKey: string; baseUrl: string; model: string } {
  const env = isServerRuntime() ? process.env : undefined;
  const apiKey =
    (env?.LLM_API_KEY ?? env?.XIAOMI_API_KEY)?.trim() ?? "";
  const baseUrl = (
    env?.LLM_BASE_URL?.trim() || MIMO_LEGACY_BASE_URL
  ).replace(/\/+$/, "");
  const model = (env?.LLM_MODEL ?? env?.MIMO_MODEL)?.trim() ?? "";
  return { apiKey, baseUrl, model };
}

/**
 * 尝试构造真实 LLM 适配器。
 * 仅当「服务端执行 + 已配置任意 OpenAI 兼容服务商 key」时返回实例，否则返回 null
 * （调用方据此回落确定性 fake）。任何运行期失败在 complete 内部被归化为 "{}"。
 */
export function createDemoRealLLM(): LLMLike | null {
  if (!isServerRuntime()) return null;
  const { apiKey, baseUrl, model } = resolveConfig();
  if (!apiKey || !baseUrl || !model) return null;

  return {
    async complete(prompt: string): Promise<string> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: prompt }],
            // 教学产物要求可预测输出，关闭流式以简化解析（与 exec 一致）
            stream: false,
            temperature: 0.7,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          console.error(
            `demo 真实 LLM 上游错误 status=${res.status}`,
          );
          return "{}";
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim();
        return text && text.length > 0 ? text : "{}";
      } catch (err) {
        console.error("demo 真实 LLM 调用失败，降级确定性兜底", err);
        return "{}";
      } finally {
        clearTimeout(timer);
      }
    },
    // demo 闭环不流式；提供单块产出以维持 LLMLike 形状（若被误用也安全）
    async *stream(prompt: string): AsyncIterable<string> {
      yield await this.complete(prompt);
    },
  };
}