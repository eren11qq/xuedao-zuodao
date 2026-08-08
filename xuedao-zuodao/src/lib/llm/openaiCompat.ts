/**
 * 通用 OpenAI 兼容 LLM 适配器，实现 LLMLike 接口。
 *
 * - 支持任意 OpenAI 兼容协议的服务商（DeepSeek / OpenAI / 小米 MiMo / 本地 Ollama…），
 *   通过环境变量配置，不再写死某一家：
 *     LLM_API_KEY     API Key（必填；兼容旧名 XIAOMI_API_KEY）
 *     LLM_BASE_URL    兼容 endpoint 根地址（含 /v1，如 https://api.deepseek.com/v1；
 *                     缺省回落小米 https://api.xiaomimimo.com/v1，兼容旧配置）
 *     LLM_MODEL       模型名（如 deepseek-chat / gpt-4o / mimo-v2.5；兼容旧名 MIMO_MODEL）
 * - 仅供服务端（Next.js API Routes / Server Actions）使用，key 只从环境变量读取，
 *   绝不进入浏览器包。
 * - 若未配置 key，调用会抛出可读错误，由 API Route 层转为结构化错误响应。
 * - OpenAI 兼容协议：POST {LLM_BASE_URL}/chat/completions，Bearer 鉴权。
 */

import "server-only";
import { NextResponse } from "next/server";
import type { LLMLike } from "../teachingAgent/types";

/** 旧配置（仅设 XIAOMI_API_KEY 时）的兼容 endpoint 与默认模型 */
const MIMO_LEGACY_BASE_URL = "https://api.xiaomimimo.com/v1";

/** 请求超时：教学/判分是长指令，给 60s */
const REQUEST_TIMEOUT_MS = 60_000;

/** 运行期从 env 解析服务商配置（key/base/model，均兼容旧名） */
function resolveConfig(): { apiKey: string; baseUrl: string; model: string } {
  const apiKey = (process.env.LLM_API_KEY ?? process.env.XIAOMI_API_KEY)?.trim() ?? "";
  const baseUrl = (process.env.LLM_BASE_URL?.trim() || MIMO_LEGACY_BASE_URL).replace(/\/+$/, "");
  const model = (process.env.LLM_MODEL ?? process.env.MIMO_MODEL)?.trim() ?? "";
  return { apiKey, baseUrl, model };
}

/** 是否已配置任意 OpenAI 兼容服务商 key */
export function hasLlmKey(): boolean {
  return resolveConfig().apiKey !== "";
}

/** 已配置的模型名（status 展示用；未配置返回空串） */
export function resolveModelName(): string {
  return resolveConfig().model;
}

/** 可读错误：携带用户可理解的信息，API 层会透传给前端 */
export class LLMApiError extends Error {
  /** HTTP 状态码（上游或本地） */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "LLMApiError";
    this.status = status;
  }
}

/**
 * LLM 可读错误 → 统一 LLM_ERROR 响应（API 路由收敛，透传 err.status）。
 * LLMApiError 的 message 均为固定中文文案（按状态区分：429/401/403/504/502），
 * 无上游 detail 泄漏，因此调用方缺省直接用 err.message。
 * @param message 覆盖文案（仅在需要统一话术时传入，当前无路由使用）
 */
export function toApiErrorResponse(
  err: LLMApiError,
  message?: string,
): NextResponse {
  return NextResponse.json(
    { error: { code: "LLM_ERROR", message: message ?? err.message } },
    { status: err.status },
  );
}

/** 跨运行时 AbortError 判定：部分运行时 DOMException 并非 Error 子类，按 name 匹配 */
function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: string }).name === "AbortError"
  );
}

/** 上游 HTTP 错误 → 可读 LLMApiError（非流式与流式共用） */
function upstreamError(status: number): LLMApiError {
  if (status === 401 || status === 403) {
    return new LLMApiError("API Key 无效或没有权限。", status);
  }
  if (status === 429) {
    return new LLMApiError("请求太频繁，请稍后重试。", 429);
  }
  return new LLMApiError("模型服务暂时不可用，请稍后重试。", 502);
}

/**
 * 调用一次 chat completions，返回 assistant 文本。
 * 由于环境变量是 Node 运行时读取，此模块只允许被服务端代码 import，
 * 因此它不 export 浏览器可用的任何函数（避免误打包）。
 */
async function completeChat(prompt: string, system?: string): Promise<string> {
  const { apiKey, baseUrl, model } = resolveConfig();
  if (!apiKey) {
    throw new LLMApiError(
      "服务端未配置 LLM_API_KEY，请在 .env.local 中填写模型服务商 API Key。",
      500,
    );
  }
  if (!model) {
    throw new LLMApiError(
      "服务端未配置 LLM_MODEL（如 deepseek-chat），请在 .env.local 中填写。",
      500,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(system ? [{ role: "system", content: system }] : []),
            { role: "user", content: prompt },
          ],
          // 教学产物要求可预测输出，关闭流式以简化解析
          stream: false,
          temperature: 0.7,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new LLMApiError("请求超时，请稍后重试。", 504);
      }
      throw new LLMApiError("无法连接 LLM 服务，请检查网络后重试。", 502);
    }

    if (!res.ok) {
      let detail = "";
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        detail = body.error?.message ?? "";
      } catch {
        // 忽略响应体解析失败，仅用状态码
      }
      console.error(`LLM 上游返回错误 status=${res.status}`, { detail });
      throw upstreamError(res.status);
    }

    let data: {
      choices?: Array<{ message?: { content?: string } }>;
    };
    try {
      data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
    } catch (err) {
      if (isAbortError(err)) {
        throw new LLMApiError("请求超时，请稍后重试。", 504);
      }
      throw new LLMApiError("LLM 返回内容解析失败，请重试。", 502);
    }

    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new LLMApiError("LLM 返回为空，请重试。", 502);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 流式调用一次 chat completions，逐块产出 assistant 文本（SSE delta）。
 * 供 /api/exec 打字机输出；超时/错误语义与 completeChat 一致。
 * 可选 externalSignal：客户端断开时联动中止上游 fetch，避免 token 白耗。
 */
async function* completeStream(
  prompt: string,
  system?: string,
  externalSignal?: AbortSignal,
): AsyncGenerator<string> {
  const { apiKey, baseUrl, model } = resolveConfig();
  if (!apiKey) {
    throw new LLMApiError(
      "服务端未配置 LLM_API_KEY，请在 .env.local 中填写模型服务商 API Key。",
      500,
    );
  }
  if (!model) {
    throw new LLMApiError(
      "服务端未配置 LLM_MODEL（如 deepseek-chat），请在 .env.local 中填写。",
      500,
    );
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            ...(system ? [{ role: "system", content: system }] : []),
            { role: "user", content: prompt },
          ],
          stream: true,
          temperature: 0.7,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new LLMApiError("请求超时，请稍后重试。", 504);
      }
      throw new LLMApiError("无法连接 LLM 服务，请检查网络后重试。", 502);
    }

    if (!res.ok) {
      let detail = "";
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        detail = body.error?.message ?? "";
      } catch {
        // 忽略响应体解析失败，仅用状态码
      }
      console.error(`LLM 上游返回错误 status=${res.status}`, { detail });
      throw upstreamError(res.status);
    }

    if (!res.body) {
      throw new LLMApiError("LLM 返回为空，请重试。", 502);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE 行可能被 TCP 分片切半：先按行拆，末段残留留到下次
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") return;
          try {
            const json = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = json.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta.length > 0) yield delta;
          } catch {
            // 忽略非 JSON 行（如注释），继续读下一行
          }
        }
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw new LLMApiError("请求超时，请稍后重试。", 504);
      }
      throw err;
    }
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * 生产用 LLM 适配器：注入 teachingAgent 的三条业务路径
 * （生成课程 / 判分 / 执行提示词 / demo 闭环）。
 * LLMLike.complete 即一次 chat 调用；stream 供 API 路由做 SSE 打字机输出。
 */
export function createOpenAICompatLLM(): LLMLike {
  return {
    async complete(prompt: string): Promise<string> {
      return completeChat(prompt);
    },
    stream(prompt: string, signal?: AbortSignal): AsyncIterable<string> {
      return completeStream(prompt, undefined, signal);
    },
  };
}
