/**
 * 判分 API（t09）
 *
 * - 服务端持有 LLM key（任意 OpenAI 兼容服务商），前端只调本接口，浏览器包零 key。
 * - 复用 teachingAgent.checkHomework / checkHomeworkRuleBased：有 key 语义判分，
 *   无 key 走「无 AI 规则判分」（评委现场即时判分标准）。
 * - 失败时返回可读错误结构 { error: { code, message } }，供前端展示重试。
 */

import { NextResponse } from "next/server";
import { LLMApiError, toApiErrorResponse } from "@/lib/llm/openaiCompat";
import { hasLlmKey, resolveLLM } from "@/lib/llm/resolveLLM";
import type { MigrationQuestion } from "@/lib/teachingAgent";
import { checkHomework, checkHomeworkRuleBased } from "@/lib/teachingAgent";
import { isLesson } from "@/lib/teachingAgent/guards";
import { enforceRateLimit } from "@/lib/rateLimit/withRateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** 最小结构校验：只放行具备三字段的迁移题（ticket-14e） */
function isMigrationQuestion(value: unknown): value is MigrationQuestion {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.question === "string" &&
    v.question.trim() !== "" &&
    typeof v.rubric === "string" &&
    typeof v.expected === "string" &&
    v.expected.trim() !== ""
  );
}

export async function POST(request: Request) {
  // 路由层限流：超限直接 429，不进 LLM
  const limited = enforceRateLimit(request, "/api/check");
  if (limited) {
    return limited;
  }

  let body: {
    lesson?: unknown;
    submission?: unknown;
    migrationAnswer?: unknown;
    migrationQuestion?: unknown;
  } | null = null;
  try {
    const parsed = (await request.json()) as unknown;
    body =
      parsed !== null && typeof parsed === "object"
        ? (parsed as {
            lesson?: unknown;
            submission?: unknown;
            migrationAnswer?: unknown;
            migrationQuestion?: unknown;
          })
        : null;
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "请求体不是合法 JSON。" } },
      { status: 400 },
    );
  }
  if (body === null) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "请求体格式不正确。" } },
      { status: 400 },
    );
  }
  const lesson = body.lesson;
  const submission = typeof body.submission === "string" ? body.submission : "";
  const migrationAnswer =
    typeof body.migrationAnswer === "string" ? body.migrationAnswer : "";
  const migrationQuestion = isMigrationQuestion(body.migrationQuestion)
    ? body.migrationQuestion
    : undefined;

  // 有界长度校验：超长入参一律 400，防止下游 LLM 上下文溢出
  const lessonSerialized = JSON.stringify(lesson) ?? "";
  if (lessonSerialized.length > 20000) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "lesson 过长（序列化 ≤20000 字）。" } },
      { status: 400 },
    );
  }
  if (submission.length > 10000) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "作业内容过长（≤10000 字）。" } },
      { status: 400 },
    );
  }
  if (migrationAnswer.length > 20000) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "迁移答案过长（≤20000 字）。" } },
      { status: 400 },
    );
  }
  if (
    migrationQuestion !== undefined &&
    JSON.stringify(migrationQuestion).length > 20000
  ) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "迁移题过长（序列化 ≤20000 字）。" } },
      { status: 400 },
    );
  }

  if (!isLesson(lesson)) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "lesson 结构不合法。" } },
      { status: 400 },
    );
  }

  const trimmed = submission.trim();
  if (!trimmed) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "作业内容不能为空。" } },
      { status: 400 },
    );
  }

  try {
    // 无 key（demo 模式）：走「无 AI 规则判分」——按课程要素的关键词逐项命中判定，
    // 评委现场不用 AI 也能秒出可解释判分；命中正确样例时自然全命中。
    // 有 key：真实 AI 判分（任意 OpenAI 兼容服务商，防注入护栏在 checkHomework 内部）
    const result = hasLlmKey()
      ? migrationAnswer.trim() !== ""
        ? await checkHomework(lesson, trimmed, resolveLLM(), migrationAnswer, migrationQuestion)
        : await checkHomework(lesson, trimmed, resolveLLM())
      : checkHomeworkRuleBased(lesson, trimmed);
    return NextResponse.json({ check: result });
  } catch (err) {
    if (err instanceof LLMApiError) {
      console.error("/api/check LLM error", err);
      return toApiErrorResponse(err);
    }
    return NextResponse.json(
      { error: { code: "INTERNAL", message: "服务器内部错误，请稍后重试。" } },
      { status: 500 },
    );
  }
}
