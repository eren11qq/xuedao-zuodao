/** 学到做到 教学 agent 核心逻辑层类型定义。唯一业务 seam。 */

/** 判分要素（作业必须命中的关键点） */
export interface HomeworkElement {
  id: string;
  label: string;
  /** 帮助判分 LLM 判断用户作业是否命中该要素 */
  hint: string;
}

/**
 * 教学法循环中的一个阶段（ticket-13，参考 keating lesson-plan.ts）。
 *
 * 七阶段固定 id：orient / intuition / formal-core / misconceptions /
 * examples / practice / transfer。每阶段由「标题 + 目的 + 要点清单」构成。
 */
export type PhaseId =
  | "orient"
  | "intuition"
  | "formal-core"
  | "misconceptions"
  | "examples"
  | "practice"
  | "transfer";

export interface LessonPhase {
  /** 阶段 id（fixed：orient/intuition/formal-core/misconceptions/examples/practice/transfer） */
  id: PhaseId;
  /** 阶段标题（如「直觉引入」「误解修复」） */
  title: string;
  /** 该阶段的教学目的（一句话） */
  purpose: string;
  /** 要点清单（bullet 化教学内容） */
  bullets: string[];
}

/** 一节课（固定模板 + LLM 填充的产物） */
export interface Lesson {
  id: string;
  title: string;
  topic: string;
  /** 课程正文（含基础说明与示例）——旧版扁平内容，缺省 phases 时作为回退展示 */
  content: string;
  /** 作业要求描述 */
  homework: string;
  /** 判分关键要素清单 */
  elements: HomeworkElement[];
  /** 下一课 id，null 表示当前是最后一课 */
  nextLessonId: string | null;
  /** 教学法循环分阶段内容（ticket-13，可选：旧课程/兜底可无，UI 回退到 content） */
  phases?: LessonPhase[];
  /**
   * 正确样例（ticket：判分锚点）——人工审核过的、命中全部要素的示范作业。
   * 判分时注入 prompt 作为对照基准；旧课程缺省时判分退回「要素 hint」模式。
   */
  example?: string;
  /**
   * 常见错误（ticket：判分锚点）——2~3 个应全部遗漏的反面案例。
   * 判分时注入 prompt 作为「别踩雷」参照；旧课程缺省时判分退回「要素 hint」模式。
   */
  commonMistakes?: string[];
}

/** 判分结果：逐要素命中/遗漏 + 反馈 */
export interface ElementResult {
  element: HomeworkElement;
  hit: boolean;
  feedback: string;
  /**
   * 该要素对应的用户答案原文片段（ticket：卡片分区展示）。
   * 判分 LLM 从用户提交中摘录；旧判分结果缺省时由调用方回退整段提交。
   */
  evidence?: string;
}

/** 五种掌握度级别（与 keating mastery.ts 相同枚举；ticket-16a） */
export type MasteryLevel =
  | "novice"
  | "beginner"
  | "competent"
  | "proficient"
  | "expert";

/** 判分结果集合 */
export interface CheckResult {
  /** 是否全部命中（通过） */
  passed: boolean;
  /** 完成度 0~100 */
  mastery: number;
  results: ElementResult[];
  /** 迁移题判定（ticket-14：提交了迁移题答案时出现，否则缺省——兼容旧调用） */
  migration?: { hit: boolean; feedback: string };
  /** 掌握度级别（ticket-16b：checkHomework 自动挂载；旧数据缺省） */
  level?: MasteryLevel;
  /** 中文称号（ticket-16b：如「融会贯通」） */
  levelLabel?: string;
  /** 遗漏维度（ticket-16c：未命中要素 label） */
  gaps?: string[];
  /** 命中亮点（ticket-16c：命中要素 label） */
  strengths?: string[];
  /** 下一步建议（ticket-16c：「重点补：…」+「保持：…」） */
  nextSteps?: string[];
}

/**
 * 迁移题（ticket-14，参考 keating quiz.ts 的 transfer 题型）。
 * 要求学习者把刚学的知识迁移到新场景，而非复述原文。
 */
export interface MigrationQuestion {
  /** 题目（换一个领域/场景，逼学习者迁移） */
  question: string;
  /** 判分要点（LLM 判定答案命中与否的指引，相当于 rubric） */
  rubric: string;
  /** 参考答案要点（教学期望，展示给学习者看差距） */
  expected: string;
}

/**
 * 知识卡片：一节课拆成多个知识点，每个知识点沉淀一张卡片。
 *
 * - passed=true  → 该知识点已掌握（点开显示标准「已掌握」）
 * - passed=false → 该知识点有冲突（点开用红色字体标注「你的回答缺什么 vs 教学期望」）
 *
 * ticket-15 起增加间隔复习字段：
 * - nextReviewAt 由 buildKnowledgeCards 首次判分写入（= estimateNextReview(mastery)）
 * - reviewCount 累计复习次数（复习一次 +1）
 */
export interface KnowledgeCard {
  /** 课程 id（同课多张卡共用） */
  lessonId: string;
  /** 学的主题（卡片组大标题用） */
  topic: string;
  /** 课程标题 */
  lessonTitle: string;
  /** 知识点 id（对应判分要素 id，如 role/task/format） */
  pointKey: string;
  /** 知识点名称（如「角色设定」「输出格式」） */
  pointLabel: string;
  /** 知识点要点说明（教学期望摘要） */
  pointSummary: string;
  /** 整课完成度 0~100 */
  mastery: number;
  /** 该知识点是否命中（true=已掌握 / false=冲突） */
  passed: boolean;
  /** 冲突：你的回答缺什么（未命中时展示，UI 用红字） */
  gap: string;
  /** 教学期望：该知识点要求（来自 element.hint） */
  expected: string;
  /** 用户当时的提交原文 */
  submission: string;
  /**
   * 该知识点对应的用户答案片段（ticket：卡片分区展示）。
   * 点开卡片时「你的回答」优先展示此片段；旧卡缺省时回退整段 submission。
   */
  evidence?: string;
  completedAt: string;
  /** 下次复习时间（ISO 字符串；ticket-15 间隔复习，旧卡可能缺省） */
  nextReviewAt?: string;
  /** 已复习次数（0 = 首次学习尚未复习；ticket-15 间隔复习，旧卡可能缺省） */
  reviewCount?: number;
}

/** 可注入 LLM 接口：测试注入 fake，生产注入 OpenAI 兼容适配器（见 src/lib/llm/openaiCompat.ts） */
export interface LLMLike {
  complete(prompt: string): Promise<string>;
  /**
   * 可选流式：逐块产出回复文本。API 路由优先用它做 SSE 打字机输出；
   * 未实现时路由回退到 complete 一次拿全量。
   * 可选 signal：客户端断开时中止上游流（防止 token 白耗与已关闭流上抛未捕获异常）。
   */
  stream?: (prompt: string, signal?: AbortSignal) => AsyncIterable<string>;
}