/**
 * 浏览器演示用的 fake LLM（零 API 成本，供无 LLM_API_KEY 降级）
 *
 * 素材库课程（buildLessonPromptFromPoint 固定句「人工打磨的教学种子」）与
 * 素材库判分（buildCheckPrompt 带「正确样例」锚点段）的 prompt 均返回非法 JSON，
 * → teachingAgent 走确定性兜底：课程 = 人工 contentSeed、判分 = 「判分暂不可用」。
 * 这样无 key 环境不返回与点要素不匹配的假数据。
 *
 * 迁移题判定与现场执行仍返回固定模拟数据（ticket-14c / ticket-07 demo 可跑）。
 */

import type { LLMLike } from "../teachingAgent/types";

/** 迁移题判定：全部命中（ticket-14c：demo 可跑，交作业带出 migration 判定） */
const MIGRATION_CHECK_HIT = JSON.stringify({
  hit: true,
  feedback:
    "你把「角色-任务-格式」三要素成功搬到了产品需求文档场景，结构保留得完整。",
});

/**
 * 迁移题判定：遗漏（ticket-14c 演示「未迁移」用）。
 * 触发方式：迁移题答案中包含「迁移遗漏」→ 判定未命中。
 */
const MIGRATION_CHECK_PARTIAL = JSON.stringify({
  hit: false,
  feedback: "这更像是对课程内容的复述，还没有把三要素真正用到一个新的场景里。",
});

/** 现场执行用户提示词的模拟输出（ticket-07：wow 时刻） */
const EXEC_RESULT = [
  "☕ 3 分钟就能喝上的手冲挂耳，打工人的续命新姿势！坚果香混着黑巧，一口回魂，熬夜党冲🏃♂️",
  "深度烘焙不酸涩，挂耳一撕一冲，办公室秒变精品咖啡馆～早八人都在偷偷囤😎",
  "黑巧醇香+坚果余韵，这不比排队咖啡店香？3 分钟 get 精致生活，懒人福音✨",
].join("\n");

/**
 * AI 助教开场（无 key 演示）：第一步教学引导，不带推进标记。
 * 触发：advanceKickoff 的「我们刚开始这节课」开场指令。
 */
const TUTOR_OPENING = [
  "好的，我们开始第一步 👇",
  "先别急着记笔记，跟我动手做：打开你的编辑器，新建一个文件，用最简单的一句话完成第一次「最小可验证」——比如打印一行 hello。",
  "做完了把你看到的结果告诉我，我们继续往下走。",
].join("\n");

/**
 * AI 助教推进（无 key 演示）：固定模拟「已掌握」，推进到下一阶段。
 * 触发：用户对助教教学话术的任何后续回答。
 * 每次回复都带「→ 进入下一阶段」标记 → 前端自动推进知识图谱，演示闭环可见。
 */
const TUTOR_STEP = [
  "→ 进入下一阶段",
  "这一步你完成了 ✅ 我们继续下一个点。",
  "核心就一句话：把任务拆成最小可验证的一步，先跑通它，再谈优化。",
  "现在轮到你：把刚才的动作再拆小一步做一次，然后告诉我你看到了什么。",
].join("\n");

/**
 * AI 助教节点选讲（无 key 演示）：学习者点击图谱节点后，围绕所选阶段开讲，不带推进标记。
 * 触发：advanceKickoff 的「学习者主动选择学习第 N 阶段」指令。
 * 不带推进标记 → 前端停在所选阶段（配合页面层修复：开场不再自动推进），
 * 推进仍由学习者回答后触发，避免「点第 2 点却跳到第 3 点」。
 */
const TUTOR_PHASE_SELECT = (phaseTitle: string) => [
  `好的，我们来看「${phaseTitle}」这一步 👇`,
  "我先用大白话讲两句，你听懂了就用自己的话回答我一个小问题，答对了我们才继续下一步。",
  "别急着往下看——这一点的关键，是你能用自己的话说清楚它，而不是记住原文。",
].join("\n");

/** 演示用 fake LLM 的完整回复（complete 与 stream 共用） */
async function demoComplete(prompt: string): Promise<string> {
  // 模拟网络延迟，显示加载态
  await new Promise((r) => setTimeout(r, 450));
  // 路由标记均收窄为 teachingAgent 各 prompt 构建器里的固定模板短语：
  // 用户现场执行的提示词即使包含「判分/助教/主题：」等词，也不会误入这些分支。
  // 迁移题判定（ticket-14c）：buildMigrationCheckPrompt 固定句「学习者的迁移答案」，
  // 必须先于「教学判分 agent」分支（该 prompt 同时含两句）。
  if (prompt.includes("学习者的迁移答案")) {
    return prompt.includes("迁移遗漏")
      ? MIGRATION_CHECK_PARTIAL
      : MIGRATION_CHECK_HIT;
  }
  // 作业判分（buildCheckPrompt 首句「你是一名教学判分 agent。」）。
  // 素材库课程判分一律带「正确样例」锚点段，fake 无法按点要素判定 →
  // 返回非法 JSON 触发 teachingAgent 降级「判分暂不可用」，不返回假命中/假遗漏。
  if (prompt.includes("教学判分 agent")) return "{}";
  // 图谱节点选讲（advanceKickoff「学习者主动选择学习第 N 阶段」）：
  // 必须先在「学到做到」的 AI 学习助手」多轮教学分支之前判定——
  // 该 prompt 经 buildTutorPrompt 包裹后同时含两句话。返回不带推进标记的
  // 阶段开讲话术，让点击节点后停在所选阶段（页面层开场不再自动推进）。
  const phaseSelectMatch = prompt.match(/「([^」]+)」.*请围绕该阶段开始教学/);
  if (prompt.includes("学习者主动选择学习") && phaseSelectMatch) {
    return TUTOR_PHASE_SELECT(phaseSelectMatch[1]);
  }
  // AI 助教多轮教学（/api/exec + lesson：buildTutorPrompt 构造的 prompt）。
  // 无 key 时返回固定演示教学话术：开场引导教学，用户回答后每次推进一个阶段，
  // 让评委无 key 也能看到「助教教学 + 图谱推进」的完整闭环。
  // 该 prompt 首句固定为「你是「学到做到」的 AI 学习助手」，不含「挂耳」，
  // 不会误入下方 EXEC_RESULT。
  if (prompt.includes("学到做到」的 AI 学习助手")) {
    // 开场指令（advanceKickoff「我们刚开始这节课」）：先教不推进
    if (prompt.includes("我们刚开始这节课")) return TUTOR_OPENING;
    // 用户后续回答：固定模拟「已掌握」并推进下一阶段
    return TUTOR_STEP;
  }
  // 素材库课程（buildLessonPromptFromPoint 固定句「人工打磨的教学种子」）。
  // fake 无法拼出点课程，返回非法 JSON → teachingAgent 走 contentSeed 确定性兜底，
  // 保证无 key 环境下 pointId 开课同样拿到正确课程。
  if (prompt.includes("人工打磨的教学种子")) return "{}";
  // 到这里的是「现场执行用户写的那条提示词」（ticket-07 wow 时刻）：
  // 返回与内容匹配的真实感输出。
  if (prompt.includes("挂耳")) return EXEC_RESULT;
  return "这是对这条提示词的现场执行结果。你的思路清晰，AI 已经按你的要求开始工作了。";
}

/**
 * 构造演示用 fake LLM。
 * 素材库课程/判分走确定性兜底；迁移题与现场执行返回固定模拟数据。
 * stream 单块返回（保留 450ms 模拟延迟），供 /api/exec SSE 路径复用。
 */
export function createDemoLLM(): LLMLike {
  return {
    complete: demoComplete,
    async *stream(prompt: string): AsyncIterable<string> {
      yield await demoComplete(prompt);
    },
  };
}
