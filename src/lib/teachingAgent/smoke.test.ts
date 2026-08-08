import { describe, expect, it, vi } from "vitest";
import {
  buildKnowledgeCards,
  checkHomework,
  checkHomeworkRuleBased,
  executePrompt,
  generateLessonFromPoint,
  runDemoFromPoint,
} from "./index";
import type { CheckResult, Lesson, LLMLike } from "./types";
import { estimateNextReview } from "./retention";
import { KNOWLEDGE_POINTS } from "../knowledgePoints";
import {
  LEVEL_LABELS_CN,
  classifyMasteryLevel,
} from "./level";

/** fake LLM：零 API 成本，固定响应 */
function createFakeLLM(response: string): LLMLike {
  return {
    async complete(_prompt: string) {
      return response;
    },
  };
}

describe("teachingAgent 模块骨架（ticket-01 冒烟）", () => {
  it("导出核心函数（素材库驱动：生成/判分/demo 闭环）", () => {
    expect(generateLessonFromPoint).toBeTypeOf("function");
    expect(checkHomework).toBeTypeOf("function");
    expect(runDemoFromPoint).toBeTypeOf("function");
  });

  it("fake LLM 可用（后续所有测试的基座）", async () => {
    const llm = createFakeLLM("固定响应");
    await expect(llm.complete("任意提示")).resolves.toBe("固定响应");
  });
});

describe("checkHomework（ticket-03）", () => {
  // 第一课三要素课程
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  const allHit = JSON.stringify([
    { id: "role", hit: true, feedback: "角色设定很清晰！" },
    { id: "task", hit: true, feedback: "任务描述明确！" },
    { id: "format", hit: true, feedback: "输出格式有限定！" },
  ]);

  it("全部命中：返回 hit:true 与鼓励式反馈、passed:true、mastery:100", async () => {
    const result = await checkHomework(
      lesson,
      "你是一个写作助手…",
      createFakeLLM(allHit),
    );

    expect(result.results).toHaveLength(3);
    expect(result.results.every((r) => r.hit === true)).toBe(true);
    expect(result.results[0]!.feedback.length).toBeGreaterThan(0);
    expect(result.passed).toBe(true);
    expect(result.mastery).toBe(100);
  });

  it("部分遗漏：遗漏要素 hit:false 且有改进反馈，其余要素不受影响", async () => {
    const response = JSON.stringify([
      { id: "role", hit: true, feedback: "角色设定清晰" },
      {
        id: "task",
        hit: false,
        feedback: "没有写明具体任务，请补充要 AI 做什么",
      },
      { id: "format", hit: true, feedback: "输出格式有限定" },
    ]);
    const result = await checkHomework(
      lesson,
      "你是一个写作助手",
      createFakeLLM(response),
    );

    expect(result.results[0]!.hit).toBe(true);
    expect(result.results[1]!.hit).toBe(false);
    expect(result.results[1]!.feedback).toContain("具体任务");
    expect(result.results[2]!.hit).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.mastery).toBe(67); // 2/3 ≈ 67
  });

  it("完全不符：所有要素 hit:false、允许重交（passed:false）", async () => {
    const response = JSON.stringify([
      { id: "role", hit: false, feedback: "没有角色设定" },
      { id: "task", hit: false, feedback: "没有任务描述" },
      { id: "format", hit: false, feedback: "没有输出格式" },
    ]);
    const result = await checkHomework(
      lesson,
      "随便写的作业",
      createFakeLLM(response),
    );

    expect(result.results.every((r) => r.hit === false)).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.mastery).toBe(0);
  });

  it("结果结构与契约一致：{ element, hit, feedback }[]，且与 elements 同序", async () => {
    const result = await checkHomework(lesson, "作业", createFakeLLM(allHit));

    expect(result.results.map((r) => r.element.id)).toEqual([
      "role",
      "task",
      "format",
    ]);
    result.results.forEach((r) => {
      expect(r.element).toBeDefined();
      expect(typeof r.hit).toBe("boolean");
      expect(typeof r.feedback).toBe("string");
    });
  });

  it("LLM 被按预期调用：提示词包含课程作业要求与要素清单", async () => {
    const complete = vi.fn().mockResolvedValue(allHit);
    const llm: LLMLike = { complete };

    await checkHomework(lesson, "作业内容", llm);

    expect(complete).toHaveBeenCalledTimes(1);
    const prompt = complete.mock.calls[0][0];
    expect(prompt).toContain("写一条角色提示词");
    expect(prompt).toContain("角色设定");
    expect(prompt).toContain("任务描述");
  });

  it("容错：LLM 返回非法 JSON 时降级（全遗漏 + 可重试反馈，不抛错）", async () => {
    const result = await checkHomework(
      lesson,
      "作业",
      createFakeLLM("服务暂时不可用"),
    );

    expect(result.results).toHaveLength(3);
    expect(result.results.every((r) => r.hit === false)).toBe(true);
    expect(result.results.every((r) => r.feedback.length > 0)).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.mastery).toBe(0);
  });

  it("容错：空提交也安全（不被当作外部状态，返回完整结果）", async () => {
    const result = await checkHomework(lesson, "", createFakeLLM(allHit));
    expect(result.results).toHaveLength(3);
  });
});

describe("判分参照物注入（ticket：example/commonMistakes 锚点）", () => {
  // 带判分锚点的课程：example 为人工审核过的正确样例，commonMistakes 为应全漏的反面案例
  const anchoredLesson: Lesson = {
    id: "lesson-anchored",
    title: "写出你的第一条角色提示词",
    topic: "AI",
    content: "内容",
    homework: "写一条包含角色设定、任务描述、输出格式的提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    example:
      "你是一位资深前端工程师。请帮我检查这段 React 代码的性能问题，用列表输出 3 条最严重的，并给出修改建议。",
    commonMistakes: ["帮我写代码", "你是个专家，帮我优化一下"],
    nextLessonId: null,
  };

  // 无锚点的旧课程（向后兼容场景）
  const plainLesson: Lesson = {
    id: "lesson-plain",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  const allHit = JSON.stringify([
    { id: "role", hit: true, feedback: "好" },
    { id: "task", hit: true, feedback: "好" },
    { id: "format", hit: true, feedback: "好" },
  ]);

  it("带锚点的课程：判分提示词包含正确样例与常见错误（判分有参照物）", async () => {
    const complete = vi.fn().mockResolvedValue(allHit);
    const llm: LLMLike = { complete };

    await checkHomework(anchoredLesson, "作业内容", llm);

    expect(complete).toHaveBeenCalledTimes(1);
    const prompt = complete.mock.calls[0][0];
    expect(prompt).toContain("正确样例");
    expect(prompt).toContain("资深前端工程师");
    expect(prompt).toContain("常见错误");
    expect(prompt).toContain("帮我写代码");
  });

  it("无锚点的旧课程：判分提示词不含参照段（向后兼容）", async () => {
    const complete = vi.fn().mockResolvedValue(allHit);
    const llm: LLMLike = { complete };

    await checkHomework(plainLesson, "作业内容", llm);

    expect(complete).toHaveBeenCalledTimes(1);
    const prompt = complete.mock.calls[0][0];
    expect(prompt).not.toContain("正确样例");
    expect(prompt).not.toContain("常见错误");
  });
});

describe("generateLessonFromPoint / runDemoFromPoint（ticket：素材库驱动课程生成）", () => {
  const validJson = JSON.stringify({
    title: "写出你的第一条角色提示词",
    content: "由人工种子改编的课程正文",
    homework: "占位（会被素材库作业任务覆盖）",
    nextTopicHint: "",
  });

  it("按 pointId 生成课程：要素/作业/锚点/下一课全部来自素材库条目", async () => {
    const complete = vi.fn().mockResolvedValue(validJson);
    const llm: LLMLike = { complete };

    const lesson = await generateLessonFromPoint("vibe-start", llm);

    expect(lesson.id).toBe("vibe-start");
    // 判分要素来自条目（vibe-start 的三要素）
    expect(lesson.elements.map((e) => e.id)).toEqual([
      "goal-is-artifact",
      "first-project-specific",
      "self-related",
    ]);
    // 作业来自条目 task（覆盖 LLM 输出）
    expect(lesson.homework).toContain("学习目标");
    // 判分锚点注入（Ticket 01 消费的字段）
    expect(lesson.example).toContain("个人主页");
    expect(lesson.commonMistakes?.length).toBeGreaterThanOrEqual(2);
    // 路径：vibe-start → vibe-awake-1
    expect(lesson.nextLessonId).toBe("vibe-awake-1");
  });

  it("LLM 失败时用 contentSeed 确定性兜底（不抛错，仍可判分）", async () => {
    const lesson = await generateLessonFromPoint(
      "vibe-start",
      createFakeLLM("服务不可用"),
    );

    expect(lesson.id).toBe("vibe-start");
    expect(lesson.content.length).toBeGreaterThan(50);
    expect(lesson.elements).toHaveLength(3);
    expect(lesson.homework.length).toBeGreaterThan(0);
    expect(lesson.example).toContain("个人主页");
    expect(lesson.nextLessonId).toBe("vibe-awake-1");
  });

  it("未知 pointId 抛可读错误（不静默返回假课）", async () => {
    await expect(
      generateLessonFromPoint("not-exist", createFakeLLM(validJson)),
    ).rejects.toThrow();
  });

  it("runDemoFromPoint：演示作业直接用条目 example，判分走完整闭环", async () => {
    const { lesson, demo, check } = await runDemoFromPoint("vibe-start");

    expect(lesson.id).toBe("vibe-start");
    expect(demo).toContain("个人主页");
    expect(check.passed).toBe(true);
    expect(check.mastery).toBe(100);
  });
});

describe("executePrompt（ticket-07）", () => {
  it("LLM 被按预期调用：原样收到用户提示词", async () => {
    const complete = vi.fn().mockResolvedValue("这是一段 AI 输出");
    const llm: LLMLike = { complete };

    const out = await executePrompt("你是一位文案，改写这段介绍", llm);

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).toBe("你是一位文案，改写这段介绍");
    expect(out).toBe("这是一段 AI 输出");
  });

  it("返回内容去除首尾空白", async () => {
    const out = await executePrompt(
      "请写一句话",
      createFakeLLM("  你好，世界。  \n"),
    );
    expect(out).toBe("你好，世界。");
  });

  it("空白提示词：拒绝执行并抛错，不调用 LLM", async () => {
    const complete = vi.fn();
    const llm: LLMLike = { complete };

    await expect(executePrompt("   \n  ", llm)).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();
  });

  it("LLM 抛错时向上传递，由 UI 层做优雅降级 + 重试", async () => {
    const llm: LLMLike = {
      complete: () => Promise.reject(new Error("服务不可用")),
    };
    await expect(executePrompt("请写一句话", llm)).rejects.toThrow(
      "服务不可用",
    );
  });
});

describe("buildKnowledgeCards（ticket-08）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "以「AI」为主题写一条包含角色、任务、输出格式三要素的提示词。",
    elements: [
      {
        id: "role",
        label: "角色设定",
        hint: "是否设定了「你是一个…」之类的角色描述",
      },
      {
        id: "task",
        label: "任务描述",
        hint: "是否写明了「请帮我做什么…」之类的具体任务",
      },
      {
        id: "format",
        label: "输出格式",
        hint: "是否限定了「用表格/列表/一段话…」之类的输出形式",
      },
    ],
    nextLessonId: null,
  };

  const makeCheck = (
    passed: boolean,
    hits: Array<{ id: string; hit: boolean; feedback: string }>,
  ): CheckResult => ({
    passed,
    mastery: passed
      ? 100
      : Math.round((hits.filter((h) => h.hit).length / 3) * 100),
    results: lesson.elements.map((element) => {
      const found = hits.find((h) => h.id === element.id);
      return {
        element,
        hit: found?.hit ?? false,
        feedback: found?.feedback ?? "",
      };
    }),
  });

  it("全中：为每个知识点各生成一张「已掌握」卡片，共 3 张、均无冲突差距", () => {
    const check = makeCheck(true, [
      { id: "role", hit: true, feedback: "角色设定清晰" },
      { id: "task", hit: true, feedback: "任务描述明确" },
      { id: "format", hit: true, feedback: "格式限定清楚" },
    ]);

    const cards = buildKnowledgeCards(lesson, "  你是一位资深文案。…  ", check);

    expect(cards).toHaveLength(3);
    // 每个知识点一张，共用课程分组标识
    expect(cards.map((c) => c.pointKey)).toEqual(["role", "task", "format"]);
    expect(cards.map((c) => c.pointLabel)).toEqual([
      "角色设定",
      "任务描述",
      "输出格式",
    ]);
    cards.forEach((c) => {
      expect(c.lessonId).toBe("lesson-ai");
      expect(c.topic).toBe("AI");
      expect(c.lessonTitle).toBe("AI 上手课");
      expect(c.mastery).toBe(100);
      expect(c.passed).toBe(true);
      expect(c.gap).toBe("");
      expect(c.expected).toBeTruthy();
      // 提交原文去首尾空白，保留内容
      expect(c.submission).toBe("你是一位资深文案。…");
    });
  });

  it("部分遗漏：遗漏的知识点生成有冲突卡片（gap 红字内容），命中的保持已掌握", () => {
    const check = makeCheck(false, [
      { id: "role", hit: true, feedback: "角色设定清晰" },
      { id: "task", hit: true, feedback: "任务描述明确" },
      {
        id: "format",
        hit: false,
        feedback: "没有限定输出格式，AI 输出形态不可控",
      },
    ]);

    const cards = buildKnowledgeCards(
      lesson,
      "你是一个写作助手，帮我写文案",
      check,
    );

    expect(cards).toHaveLength(3);
    // 命中知识点 → 已掌握；遗漏知识点 → 有冲突（gap + expected 对应红字展示）
    expect(cards[0]).toMatchObject({ pointKey: "role", passed: true, gap: "" });
    expect(cards[1]).toMatchObject({ pointKey: "task", passed: true, gap: "" });
    expect(cards[2]).toMatchObject({
      pointKey: "format",
      passed: false,
      gap: "没有限定输出格式，AI 输出形态不可控",
      expected: "是否限定了「用表格/列表/一段话…」之类的输出形式",
    });
    // 整课完成度 2/3 ≈ 67 反映到每张卡
    expect(cards.every((c) => c.mastery === 67)).toBe(true);
  });

  it("带 evidence 的判分：每张卡片沉淀该知识点的对应回答片段", () => {
    const check = makeCheck(true, [
      { id: "role", hit: true, feedback: "角色设定清晰" },
      { id: "task", hit: true, feedback: "任务描述明确" },
      { id: "format", hit: true, feedback: "格式限定清楚" },
    ]);
    // 模拟判分 LLM 摘录的 evidence：各要素只带自己那部分原文
    const evidCheck: CheckResult = {
      ...check,
      results: [
        {
          ...check.results[0]!,
          evidence: "你是一位资深文案",
        },
        {
          ...check.results[1]!,
          evidence: "请把产品介绍改写成 3 条小红书文案",
        },
        {
          ...check.results[2]!,
          evidence: "用列表输出",
        },
      ],
    };

    const cards = buildKnowledgeCards(
      lesson,
      "你是一位资深文案，请把产品介绍改写成 3 条小红书文案，用列表输出。",
      evidCheck,
    );

    expect(cards).toHaveLength(3);
    expect(cards[0]).toMatchObject({
      pointKey: "role",
      evidence: "你是一位资深文案",
    });
    expect(cards[1]).toMatchObject({
      pointKey: "task",
      evidence: "请把产品介绍改写成 3 条小红书文案",
    });
    expect(cards[2]).toMatchObject({
      pointKey: "format",
      evidence: "用列表输出",
    });
  });
});

describe("间隔复习·遗忘曲线（ticket-15a）", () => {
  it("掌握度高 → nextReviewAt 更远（mastery 需高于阈值才有有效间隔）", () => {
    const base = "2026-01-01T00:00:00.000Z";
    const high = new Date(estimateNextReview(90, base)).getTime();
    const low = new Date(estimateNextReview(60, base)).getTime();
    expect(high).toBeGreaterThan(low);
  });
});

describe("迁移题引擎（ticket-14）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "提示词三要素：角色、任务、输出格式。",
    homework: "以「AI」为主题写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  const allHit = JSON.stringify([
    { id: "role", hit: true, feedback: "角色设定很清晰！" },
    { id: "task", hit: true, feedback: "任务描述明确！" },
    { id: "format", hit: true, feedback: "输出格式有限定！" },
  ]);

  it("checkHomework 无迁移答案 → 结果不含 migration 字段（兼容旧调用）", async () => {
    const result = await checkHomework(lesson, "作业", createFakeLLM(allHit));
    expect(result.migration).toBeUndefined();
  });

  it("checkHomework 带迁移答案 → 返回 migration 判定（按调用顺序追加一次 LLM 调用）", async () => {
    const seq = vi
      .fn()
      .mockResolvedValueOnce(allHit)
      .mockResolvedValueOnce(
        JSON.stringify({ hit: true, feedback: "迁移到位！" }),
      );
    const result = await checkHomework(
      lesson,
      "作业",
      { complete: seq },
      "把三要素用在写 PRD：明确读者角色、目标任务、章节格式。",
    );

    expect(seq).toHaveBeenCalledTimes(2);
    expect(result.migration).toEqual({ hit: true, feedback: "迁移到位！" });
  });

  it("checkHomework 迁移判定失败 → 降级为未命中 + 可重试反馈（不抛错）", async () => {
    const seq = vi
      .fn()
      .mockResolvedValueOnce(allHit)
      .mockResolvedValueOnce("服务暂时不可用");
    const result = await checkHomework(
      lesson,
      "作业",
      { complete: seq },
      "尝试迁移。",
    );

    expect(result.migration).toEqual({
      hit: false,
      feedback: "迁移判定暂时不可用，请稍后重试。",
    });
  });

  it("迁移答案前后空白被清理后再判定", async () => {
    const seq = vi
      .fn()
      .mockResolvedValueOnce(allHit)
      .mockResolvedValueOnce(JSON.stringify({ hit: true, feedback: "好" }));
    const result = await checkHomework(
      lesson,
      "作业",
      { complete: seq },
      "  把三要素用在做饭场景：…  ",
    );
    // 第二次调用收到的答案应无首尾空白
    const migrationPrompt = seq.mock.calls[1][0] as string;
    expect(migrationPrompt).not.toContain("  把三要素");
    expect(result.migration).toEqual({ hit: true, feedback: "好" });
  });
});

describe("间隔复习落卡（ticket-15b）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  function makeCheck(mastery: number): CheckResult {
    return {
      passed: mastery === 100,
      mastery,
      results: lesson.elements.map((element, i) => ({
        element,
        hit: i === 0 ? mastery === 100 : false,
        feedback: i === 0 ? "不错" : "需加强",
      })),
    };
  }

  it("buildKnowledgeCards 写入 nextReviewAt 与 reviewCount=0", () => {
    const cards = buildKnowledgeCards(
      lesson,
      "  你是一位资深文案。…  ",
      makeCheck(100),
    );

    expect(cards).toHaveLength(3);
    cards.forEach((c) => {
      // nextReviewAt 是合法 ISO 时间，且晚于当前时间（mastery=100 间隔 > 0）
      const at = new Date(c.nextReviewAt ?? "").getTime();
      expect(Number.isFinite(at)).toBe(true);
      expect(at).toBeGreaterThan(Date.now() - 1000);
      expect(c.reviewCount).toBe(0);
    });
  });

  it("掌握度越高 nextReviewAt 越远（同一基准；两个都高于到期阈值）", () => {
    const now = new Date("2026-01-01T00:00:00.000Z").toISOString();
    const high = new Date(estimateNextReview(90, now)).getTime();
    const low = new Date(estimateNextReview(65, now)).getTime();
    expect(high).toBeGreaterThan(low);
  });
});

describe("掌握度分级（ticket-16a）", () => {
  it("阈值边界：90/70/50/30/0 → expert/proficient/competent/beginner/novice", () => {
    expect(classifyMasteryLevel(90)).toBe("expert");
    expect(classifyMasteryLevel(89)).toBe("proficient");
    expect(classifyMasteryLevel(70)).toBe("proficient");
    expect(classifyMasteryLevel(69)).toBe("competent");
    expect(classifyMasteryLevel(50)).toBe("competent");
    expect(classifyMasteryLevel(49)).toBe("beginner");
    expect(classifyMasteryLevel(30)).toBe("beginner");
    expect(classifyMasteryLevel(29)).toBe("novice");
    expect(classifyMasteryLevel(0)).toBe("novice");
  });

  it("中文称号映射", () => {
    expect(LEVEL_LABELS_CN.novice).toBe("初窥门径");
    expect(LEVEL_LABELS_CN.expert).toBe("出神入化");
  });
});

describe("CheckResult 挂载掌握度分级（ticket-16b）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  it("全中 → level=expert、levelLabel=出神入化", async () => {
    const allHit = JSON.stringify([
      { id: "role", hit: true, feedback: "清晰" },
      { id: "task", hit: true, feedback: "明确" },
      { id: "format", hit: true, feedback: "有限定" },
    ]);
    const result = await checkHomework(lesson, "作业", createFakeLLM(allHit));

    expect(result.mastery).toBe(100);
    expect(result.level).toBe("expert");
    expect(result.levelLabel).toBe("出神入化");
  });

  it("全遗漏（LLM 非法 JSON 降级）→ level=novice、levelLabel=初窥门径", async () => {
    const result = await checkHomework(
      lesson,
      "作业",
      createFakeLLM("服务暂时不可用"),
    );

    expect(result.mastery).toBe(0);
    expect(result.level).toBe("novice");
    expect(result.levelLabel).toBe("初窥门径");
  });

  it("67%（2/3 命中，≥50 档）→ level=competent、levelLabel=胸有成竹", async () => {
    const response = JSON.stringify([
      { id: "role", hit: true, feedback: "清晰" },
      { id: "task", hit: true, feedback: "明确" },
      { id: "format", hit: false, feedback: "未限定格式" },
    ]);
    const result = await checkHomework(lesson, "作业", createFakeLLM(response));

    expect(result.mastery).toBe(67);
    expect(result.level).toBe("competent");
    expect(result.levelLabel).toBe("胸有成竹");
  });
});

describe("维度 gaps/strengths/nextSteps 聚合（ticket-16c）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "内容",
    homework: "写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述" },
      { id: "task", label: "任务描述", hint: "写明了具体任务" },
      { id: "format", label: "输出格式", hint: "限定了输出形式" },
    ],
    nextLessonId: null,
  };

  it("部分命中：gaps 收录遗漏、strengths 收录命中、nextSteps 给重点补+保持", async () => {
    const response = JSON.stringify([
      { id: "role", hit: true, feedback: "清晰" },
      { id: "task", hit: true, feedback: "明确" },
      { id: "format", hit: false, feedback: "未限定格式" },
    ]);
    const result = await checkHomework(lesson, "作业", createFakeLLM(response));

    expect(result.gaps).toEqual(["输出格式"]);
    expect(result.strengths).toEqual(["角色设定", "任务描述"]);
    expect(result.nextSteps).toContain("重点补：输出格式");
    expect(result.nextSteps).toContain("保持：角色设定、任务描述");
  });

  it("全中：gaps 为空、strengths 全量、nextSteps 给保持建议", async () => {
    const allHit = JSON.stringify([
      { id: "role", hit: true, feedback: "清晰" },
      { id: "task", hit: true, feedback: "明确" },
      { id: "format", hit: true, feedback: "有限定" },
    ]);
    const result = await checkHomework(lesson, "作业", createFakeLLM(allHit));

    expect(result.gaps).toEqual([]);
    expect(result.strengths).toEqual(["角色设定", "任务描述", "输出格式"]);
    expect(result.nextSteps).toEqual(["保持：角色设定、任务描述、输出格式"]);
  });
});

describe("无 AI 规则判分 checkHomeworkRuleBased（ticket：评委现场即时判分标准）", () => {
  const lesson: Lesson = {
    id: "lesson-ai",
    title: "AI 上手课",
    topic: "AI",
    content: "提示词三要素：角色、任务、输出格式。",
    homework: "以「AI」为主题写一条角色提示词",
    elements: [
      { id: "role", label: "角色设定", hint: "设定了角色描述，如「你是一位资深文案」" },
      { id: "task", label: "任务描述", hint: "写明了具体任务，而不是只喊「帮我写文案」" },
      { id: "format", label: "输出格式", hint: "限定了输出形式，如「用列表输出」" },
    ],
    nextLessonId: null,
  };

  it("命中关键词的提交：对应要素 hit、有可解释 feedback 与 evidence", () => {
    const result = checkHomeworkRuleBased(
      lesson,
      "你是一位资深文案，具体任务是帮我把产品介绍改写成 3 条小红书文案，用列表输出。",
    );

    expect(result.results).toHaveLength(3);
    expect(result.results[0]).toMatchObject({
      hit: true,
      evidence: "你是一位资深文案",
    });
    expect(result.results[0].feedback).toContain("命中");
    expect(result.results[2]).toMatchObject({ hit: true, evidence: "用列表输出" });
    expect(result.mastery).toBe(100);
    expect(result.passed).toBe(true);
    expect(result.levelLabel).toBe("出神入化");
  });

  it("空泛提交：要素不命中 → mastery 低、passed=false", () => {
    const result = checkHomeworkRuleBased(lesson, "帮我写个文案吧");

    expect(result.passed).toBe(false);
    expect(result.mastery).toBeLessThan(100);
    expect(result.results.every((r) => r.hit)).toBe(false);
    expect(result.gaps?.length).toBeGreaterThan(0);
  });

  it("反例关键词不判命中：提到「帮我写文案」不命中「任务描述」", () => {
    const result = checkHomeworkRuleBased(
      lesson,
      "你是一位资深文案，帮我写文案",
    );

    const task = result.results.find((r) => r.element.id === "task");
    expect(task?.hit).toBe(false);
  });

  it("空提交：安全返回全遗漏，不抛错", () => {
    const result = checkHomeworkRuleBased(lesson, "   ");

    expect(result.passed).toBe(false);
    expect(result.mastery).toBe(0);
  });
});

describe("素材库全卡 demo 闭环（ticket：每一环节每个卡片都要做）", () => {
  it.each(KNOWLEDGE_POINTS.map((p) => [p.id] as const))(
    "%s：课程→演示作业→判分 全通，且规则判分对正确样例给满分",
    async (pointId) => {
      const { lesson, demo, check } = await runDemoFromPoint(pointId);

      // 学：素材库课程非空、有判分要素
      expect(lesson.elements.length).toBeGreaterThan(0);
      expect(lesson.content.length).toBeGreaterThan(0);
      expect(lesson.example?.length).toBeGreaterThan(0);

      // 做 + 验：demo 判分（example 走确定性快速路径）必须全命中
      expect(demo.length).toBeGreaterThan(0);
      expect(check.passed).toBe(true);
      expect(check.mastery).toBe(100);

      // 无 AI 规则判分：正确样例必须是满分（关键词抽取质量的硬闸门）
      const rbExample = checkHomeworkRuleBased(lesson, demo);
      const missed = rbExample.results
        .filter((r) => !r.hit)
        .map((r) => r.element.label);
      expect(missed, `「${pointId}」example 规则判分遗漏：${missed.join("、")}`).toEqual([]);

      // 规则判分对乱写提交：不全中、不抛错
      const rbGarbage = checkHomeworkRuleBased(lesson, "我不知道该写什么");
      expect(rbGarbage.passed).toBe(false);
      expect(rbGarbage.results).toHaveLength(lesson.elements.length);
    },
  );
});
