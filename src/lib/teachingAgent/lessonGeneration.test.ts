/**
 * 课程生成层「无 key 降级契约」测试（P1：LLM 门测试的结构自检版）。
 *
 * teachingMethodVerification.test.ts 与 qualityGateSemantic.test.ts 依赖真实
 * LLM_API_KEY（describe.skipIf 跳过）；本文件用可控 fake LLM 验证同一契约在
 * 无 key 环境下仍成立——即 `npm run check` 每次都会跑：
 *
 * ① 七阶段结构契约：PHASE_SPECS 固定 id/title/purpose、顺序一致、每阶段有要点
 * ② 数据来源契约：作业/判分要素/正确样例/常见错误一律来自素材库，LLM 改写无效
 * ③ 降级契约：LLM 任意失败（非法 JSON / 空 / 抛错）→ contentSeed 确定性兜底，
 *    兜底课程同样满足 ①②（phases 结构完整、判分数据以素材库为准）
 * ④ 容错：未知 phase id / 缺字段的 phase 被丢弃，不污染课程结构
 */

import { describe, expect, it, vi } from "vitest";
import { PHASE_SPECS, generateLessonFromPoint } from "./index";
import { KNOWLEDGE_POINTS } from "../knowledgePoints";
import type { LLMLike } from "../teachingAgent/types";

/** fake LLM：零 API 成本，固定响应 */
function createFakeLLM(response: string): LLMLike {
  return {
    async complete(_prompt: string) {
      return response;
    },
  };
}

/** 测试夹具：真实素材库第一条目（vibe-start，与 smoke 共用） */
const point = KNOWLEDGE_POINTS.find((p) => p.id === "vibe-start")!;

/** 构造一份合法的七阶段 JSON（来自 PHASE_SPECS 单一数据源） */
function buildValidPhasesJson(
  overrides?: Record<string, unknown>,
): string {
  const phases = PHASE_SPECS.map((p) => ({
    id: p.id,
    title: p.title,
    purpose: p.purpose,
    bullets: [`${p.title}要点一`, `${p.title}要点二`],
  }));
  return JSON.stringify({
    title: "由种子改编的标题",
    phases,
    homework: "被 LLM 改写的作业（应被素材库覆盖）",
    nextTopicHint: "下一课提示",
    ...overrides,
  });
}

describe("PHASE_SPECS 七阶段结构契约（无 key 结构自检）", () => {
  it("恰好七阶段、id 顺序固定、无重复", () => {
    const ids = PHASE_SPECS.map((p) => p.id);
    expect(ids).toEqual([
      "orient",
      "intuition",
      "formal-core",
      "misconceptions",
      "examples",
      "practice",
      "transfer",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("每阶段 title/purpose 非空", () => {
    for (const p of PHASE_SPECS) {
      expect(p.title.trim().length, `「${p.id}」缺 title`).toBeGreaterThan(0);
      expect(p.purpose.trim().length, `「${p.id}」缺 purpose`).toBeGreaterThan(0);
    }
  });
});

describe("generateLessonFromPoint：合法 JSON（七阶段路径）", () => {
  it("phases 被解析并合成 content，顺序对齐 PHASE_SPECS", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM(buildValidPhasesJson()),
    );

    expect(lesson.phases?.map((p) => p.id)).toEqual(
      PHASE_SPECS.map((p) => p.id),
    );
    // content 由 phases 合成（无 content 字段时）
    expect(lesson.content.length).toBeGreaterThan(0);
    expect(lesson.content).toContain("【诊断与定位】");
  });

  it("素材库权威注入：LLM 改写 homework 无效，作业/要素/锚点仍取素材库", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM(buildValidPhasesJson()),
    );

    // 作业来自条目（非法 homework 被忽略：解析层不读该字段，注入层用 point）
    expect(lesson.homework).toBe(point.homework.task);
    // 判分要素来自条目
    expect(lesson.elements.map((e) => e.id)).toEqual(
      point.homework.elements.map((e) => e.id),
    );
    // 判分锚点/下一课来自条目
    expect(lesson.example).toBe(point.homework.example);
    expect(lesson.nextLessonId).toBe(point.nextPointId);
  });

  it("代码围栏（```json）被剥离后再解析", async () => {
    const fenced = `\`\`\`json\n${buildValidPhasesJson()}\n\`\`\``;
    const lesson = await generateLessonFromPoint(point.id, createFakeLLM(fenced));
    expect(lesson.phases).toHaveLength(PHASE_SPECS.length);
  });

  it("未知 phase id 被丢弃，合法 phase 保留（不污染整课）", async () => {
    const invaded = JSON.stringify({
      title: "本课",
      homework: "作业",
      phases: [
        { id: "hacked", title: "注入", purpose: "注入", bullets: ["x"] },
        ...PHASE_SPECS.slice(0, 2).map((p) => ({
          id: p.id,
          title: p.title,
          purpose: p.purpose,
          bullets: ["要点"],
        })),
      ],
    });
    const lesson = await generateLessonFromPoint(point.id, createFakeLLM(invaded));
    // 非法 id 被丢弃，剩余仍合成 content（不至于落入兜底）
    expect(lesson.phases?.map((p) => p.id)).toEqual([
      "orient",
      "intuition",
    ]);
  });
});

describe("generateLessonFromPoint：降级契约（LLM 失败 → 确定性兜底）", () => {
  it("非法 JSON → contentSeed 兜底：phases 七阶段完整且与 PHASE_SPECS 对齐", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM("服务暂时不可用"),
    );

    expect(lesson.phases).toHaveLength(PHASE_SPECS.length);
    expect(lesson.phases?.map((p) => p.id)).toEqual(
      PHASE_SPECS.map((p) => p.id),
    );
    for (const phase of lesson.phases ?? []) {
      expect(phase.bullets.length, `「${phase.id}」兜底无要点`).toBeGreaterThan(0);
    }
  });

  it("LLM 抛错 → 同样 contentSeed 兜底，不抛错", async () => {
    const llm: LLMLike = {
      complete: () => Promise.reject(new Error("上游 500")),
    };
    const lesson = await generateLessonFromPoint(point.id, llm);

    expect(lesson.id).toBe(point.id);
    expect(lesson.content).toBe(point.contentSeed);
    expect(lesson.phases).toHaveLength(PHASE_SPECS.length);
  });

  it("兜底课程判分数据仍以素材库为准（可判分）", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM("{}"),
    );

    expect(lesson.homework).toBe(point.homework.task);
    expect(lesson.elements.map((e) => e.id)).toEqual(
      point.homework.elements.map((e) => e.id),
    );
    expect(lesson.example).toBe(point.homework.example);
    expect(lesson.nextLessonId).toBe(point.nextPointId);
  });

  it("缺少 title 或 homework 的 JSON → 判定非法 → 兜底", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM(JSON.stringify({ content: "只有内容" })),
    );
    expect(lesson.content).toBe(point.contentSeed);
  });

  it("LLM 未被调用时（空数组响应）→ 兜底（解析失败路径）", async () => {
    const lesson = await generateLessonFromPoint(
      point.id,
      createFakeLLM("[]"),
    );
    expect(lesson.content).toBe(point.contentSeed);
  });
});

describe("generateLessonFromPoint：提示词契约", () => {
  it("提示词包含七阶段指引与素材库作业要求", async () => {
    const complete = vi.fn().mockResolvedValue(buildValidPhasesJson());
    const llm: LLMLike = { complete };

    await generateLessonFromPoint(point.id, llm);

    const prompt = complete.mock.calls[0][0] as string;
    expect(prompt).toContain(point.homework.task);
    expect(prompt).toContain(point.contentSeed);
    expect(prompt).toContain("orient");
    expect(prompt).toContain("transfer");
  });
});