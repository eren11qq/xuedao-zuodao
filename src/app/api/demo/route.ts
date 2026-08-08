/**
 * 90 秒 demo 闭环 API（t09 / t10 / ticket：素材库驱动）
 *
 * - 服务端持有 LLM key（任意 OpenAI 兼容服务商），前端只调本接口，浏览器包零 key。
 * - 复用 teachingAgent.runDemoFromPoint：一次生成 课程 → 演示作业 → 判分 三件套。
 * - 素材库开课：必传 pointId；未配置 LLM_API_KEY 时自动降级到 fake LLM，
 *   课程由人工 contentSeed 确定性兜底，保证本地/无 key 环境可跑。
 * - 失败时返回可读错误结构 { error: { code, message } }，供前端展示重试。
 */

import { NextResponse } from "next/server";
import { LLMApiError, toApiErrorResponse } from "@/lib/llm/openaiCompat";
import { getPointById } from "@/lib/knowledgePoints";
import { runDemoFromPoint } from "@/lib/teachingAgent";
import { enforceRateLimit } from "@/lib/rateLimit/withRateLimit";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  // 路由层限流（demo 策略更严：60s/10）：超限直接 429
  const limited = enforceRateLimit(request, "/api/demo");
  if (limited) {
    return limited;
  }

  let pointId: string | undefined;
  try {
    const body = (await request.json()) as { pointId?: unknown };
    pointId =
      typeof body.pointId === "string" ? body.pointId.trim() : undefined;
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "请求体不是合法 JSON。" } },
      { status: 400 },
    );
  }

  if (!pointId) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "pointId 不能为空。" } },
      { status: 400 },
    );
  }
  if (pointId.length > 100) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "pointId 过长（≤100 字）。" } },
      { status: 400 },
    );
  }
  if (!getPointById(pointId)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: `知识点不存在：${pointId}` } },
      { status: 404 },
    );
  }

  try {
    // demo 走素材库驱动快路径：课程/演示/判分均由人工 contentSeed 与样例兜底；
    // 已配置 LLM_API_KEY 时经真实 LLM 生成（无 key 或失败时自动降级 fake），
    // 默认确定性输出，保证本地/无 key 环境开箱可跑（见文件头注释）
    const result = await runDemoFromPoint(pointId);
    return NextResponse.json(result);
  } catch (err) {
    console.error("/api/demo runDemoFromPoint failed", err);
    if (err instanceof LLMApiError) {
      return toApiErrorResponse(err);
    }
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "服务器内部错误，请稍后重试。" } },
      { status: 500 },
    );
  }
}
