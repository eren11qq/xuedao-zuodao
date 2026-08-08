/**
 * 运行模式状态（让评委一眼看出是否真实 AI）
 *
 * 纯读取 env，不触发任何 LLM 调用；浏览器可安全调用。
 * - 已配置 LLM_API_KEY（兼容旧 XIAOMI_API_KEY）→ mode: "llm"（真 AI，任意 OpenAI 兼容服务商）
 * - 未配置 → mode: "demo"（降级演示）
 *
 * 只向客户端暴露业务所需的最小信息（mode + hasLlmKey 布尔）；
 * 不暴露后端具体 model 名等配置探测面。
 */

import { hasLlmKey } from "@/lib/llm/resolveLLM";

export interface LlmStatus {
  mode: "llm" | "demo";
  hasLlmKey: boolean;
}

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const configured = hasLlmKey();
  const status: LlmStatus = {
    mode: configured ? "llm" : "demo",
    hasLlmKey: configured,
  };
  return Response.json({ status });
}
