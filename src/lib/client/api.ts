/**
 * 前端 API 客户端（t09）
 *
 * 浏览器只调自有 API Routes，不接触任何 LLM key。
 * 统一处理可读错误结构 { error: { code, message } }，抛出的 Error.message 可直接展示。
 */

import type {
  CheckResult,
  Lesson,
} from "../teachingAgent/types";

/** 服务端返回的可读错误结构 */
export interface ApiErrorBody {
  error: { code: string; message: string };
}

/** 把非 2xx 响应解析为携带可读 message 的 Error */
async function parseError(res: Response): Promise<Error> {
  let message = `请求失败（${res.status}）`;
  try {
    const body = (await res.json()) as ApiErrorBody;
    if (body?.error?.message) message = body.error.message;
  } catch {
    // 响应体不是 JSON：保留默认 message
  }
  return new Error(message);
}

/**
 * 请求超时：API 路由 maxDuration 为 check/exec/lesson/migration=60s、demo=120s，
 * 取略大于最大值的 125s，确保覆盖 demo 闭环又不至于无限 pending。
 */
const REQUEST_TIMEOUT_MS = 125_000;

/** 公共 POST 请求：JSON 入参 → 解析 JSON 出参 */
async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("请求超时，请稍后重试。");
    }
    // 网络层失败（离线 / 服务未启动）
    throw new Error("无法连接服务器，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw await parseError(res);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error("服务器响应异常，请稍后重试。");
  }
}

/**
 * 判分（POST /api/check）。
 * 可选带迁移题答案（ticket-14e/f）：有值时服务端额外判定迁移题命中与否。
 * 题目由服务端按 lesson 定位（ticket-27），客户端不透传 question，防提示注入。
 */
export async function apiCheckHomework(
  lesson: Lesson,
  submission: string,
  migration?: { answer: string },
): Promise<CheckResult> {
  const data = await postJson<{ check: CheckResult }>("/api/check", {
    lesson,
    submission,
    migrationAnswer: migration?.answer,
  });
  return data.check;
}

/** AI 助教对话消息（多轮历史） */
export interface ChatTurn {
  role: "user" | "ai";
  text: string;
}

/**
 * 执行提示词（POST /api/exec，流式 SSE）。
 * 每个文本增量经 onDelta(当前累计文本) 回调，前端实时渲染（打字机效果）。
 * 返回最终完整文本；上游错误帧（{ error }）转为可读 Error。
 */
export async function apiExecutePromptStream(
  prompt: string,
  lesson: Lesson | undefined,
  history: ChatTurn[],
  currentPhaseIdx: number | undefined,
  onDelta: (full: string) => void,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    let res: Response;
    try {
      res = await fetch("/api/exec", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          ...(lesson ? { lesson } : {}),
          ...(history && history.length > 0 ? { history } : {}),
          ...(currentPhaseIdx !== undefined ? { currentPhaseIdx } : {}),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("请求超时，请稍后重试。");
      }
      throw new Error("无法连接服务器，请检查网络后重试。");
    }

    if (!res.ok) throw await parseError(res);
    if (!res.body) throw new Error("服务器响应异常，请稍后重试。");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    let sawError: string | null = null;

    // 单一标签循环：遇 `[DONE]` 或错误帧即整体终止整个读取，丢弃其后任何尾帧
    // （避免只 break 内层后外层继续读到流尾、误读非结果帧——ticket-28）。
    readLoop: while (true) {
      const { done, value } = await reader.read().catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error("请求超时，请稍后重试。");
        }
        throw err;
      });
      if (done) break readLoop;
      // SSE 行可能被 TCP 分片切半：按行拆，末段残留留到下次
      buffer += decoder.decode(value!, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") break readLoop;
        try {
          const json = JSON.parse(payload) as {
            delta?: string;
            error?: string;
          };
          if (typeof json.error === "string") {
            sawError = json.error;
            break readLoop;
          }
          if (typeof json.delta === "string" && json.delta.length > 0) {
            full += json.delta;
            onDelta(full);
          }
        } catch {
          // 忽略非 JSON 帧
        }
      }
    }

    if (sawError) throw new Error(sawError);
    return full;
  } finally {
    clearTimeout(timer);
  }
}

/** 运行模式（GET /api/status）：判断当前是真实 AI 还是降级演示 */
export interface LlmStatus {
  mode: "llm" | "demo";
  hasLlmKey: boolean;
}

export async function apiFetchLlmStatus(): Promise<LlmStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  let res: Response;
  try {
    res = await fetch("/api/status", { signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("请求超时，请稍后重试。");
    }
    throw new Error("无法连接服务器，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw await parseError(res);
  const body = (await res.json()) as { status: LlmStatus };
  return body.status;
}

/** 90 秒 demo 闭环（POST /api/demo）：按素材库 pointId 开课 */
export async function apiRunDemo(pointId: string): Promise<{
  lesson: Lesson;
  demo: string;
  check: CheckResult;
}> {
  return postJson("/api/demo", { pointId });
}
