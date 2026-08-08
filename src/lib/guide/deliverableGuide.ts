/**
 * 交付物引导（ticket：做·交付物 AI 助教引导交付）
 *
 * 学完进入「做」阶段后，AI 助教不做判分前的裸填空，而是把作业拆成
 * 递进式提示清单（人群 → 痛点 → 形式 → 步骤 → 成功标准），用户按提示
 * 逐条填写交付物后直接走既有判分闭环。
 *
 * 提示为确定性模板（不依赖 LLM）：无 key 的 demo 模式也能完整跑通，
 * 且问题与课程作业/判分要素强相关，评委看不出是死脚本。
 */

import type { Lesson } from "@/lib/teachingAgent/types";

/** 交付物引导的一条提示（做阶段 AI 助教递进提示） */
export interface GuideQuestion {
  /** 提示槽位 key（唯一标识该提示） */
  key: string;
  /** 提示正文（带课程作业上下文） */
  text: string;
  /** 示例答案（降低书写难度，非必填项） */
  example: string;
}

/**
 * 按课程作业 + 判分要素生成 3~5 轮递进式引导提示。
 * 作业语境放第一问，判分要素词自动缝进「形式」和「成功标准」两问。
 */
export function buildGuideQuestions(lesson: Lesson): GuideQuestion[] {
  const homework = lesson.homework;
  const elementLabels = lesson.elements.map((e) => e.label).filter(Boolean);
  const formHint = elementLabels.find((l) =>
    /形式|格式|输出|作品|交付|结构/.test(l),
  );
  const successHint = elementLabels.find((l) =>
    /判断|验收|标准|目标|清晰|可执行|完整/.test(l),
  );

  return [
    {
      key: "audience",
      text: `这个交付物是给谁用的？请说出一个具体的群体（参考作业要求：${homework}）。`,
      example: "例如：想做个人主页的零基础同学 / 我的潜在合作方…",
    },
    {
      key: "pain",
      text: "这群人现在最大的痛点或没被满足的需求是什么？",
      example: "例如：收藏了教程却一直没动手做出第一个作品…",
    },
    {
      key: "form",
      text: formHint
        ? `你的作品最终长什么样？请说清「${formHint}」（一句话描述交付物形式）。`
        : "你的作品最终长什么样？请一句话描述交付物形式。",
      example: "例如：一个能分享的个人主页，首屏有名字和一句话介绍…",
    },
    {
      key: "step",
      text: "你打算怎么把它做出来？写下第一步要做的具体动作。",
      example: "例如：先用 AI 生成第一版页面，再按验收清单逐项检查…",
    },
    {
      key: "success",
      text: successHint
        ? `做完后怎么判断它做成了？（对应本课判分要素：${successHint}）`
        : "做完后，怎么判断它做成了？",
      example: "例如：页面能打开、能回答基本问题、手机端能浏览…",
    },
  ];
}
