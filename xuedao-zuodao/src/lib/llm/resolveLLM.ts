/**
 * 服务端 LLM 选择器（ticket-10，通用 OpenAI 兼容版）
 *
 * - 已配置 LLM_API_KEY（兼容旧 XIAOMI_API_KEY）→ 通用 OpenAI 兼容适配器
 *   （DeepSeek / OpenAI / 小米 MiMo / Ollama 等，见 openaiCompat.ts）
 * - 未配置 → 降级到 fake（demo/llm.ts），保证本地/无 key 环境整站可跑
 *   （T10 验收点 5「无需真实 LLM 也能演示」）
 *
 * 仅供服务端 API Routes 使用；浏览器永不 import 本模块。
 */

import type { LLMLike } from "../teachingAgent/types";
import { createDemoLLM } from "../demo/llm";
import {
  createOpenAICompatLLM,
  hasLlmKey,
  resolveModelName,
} from "./openaiCompat";

export { hasLlmKey, resolveModelName };

/**
 * 按运行环境选择 LLM 实现。
 * 素材库课程由人工 contentSeed 兜底，fake 仅服务迁移题/现场执行/确定性兜底，
 * 因此不再需要 topic 参数（ticket：素材库驱动，topic 自由路径已移除）。
 */
export function resolveLLM(): LLMLike {
  if (hasLlmKey()) return createOpenAICompatLLM();
  return createDemoLLM();
}
