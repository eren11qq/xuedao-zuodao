# 《学到做到》SPEC v1.0

> 由 to-spec 将 PRD 正式化的可执行规格文档。本地 tracker 模式（.scratch/<feature>/issues/）。

## Problem Statement

用户（普通人/零基础学习者）想学新技能（尤其是 AI），但网上内容爆炸、越收集越焦虑，从未真正学会运用。现有 AI 教学工具只验证「知道」（如强制复述），不验证「做到」。用户不缺内容，缺的是**注意力强制收敛**与**"做到"的验证机制**。

## Solution

《学到做到》：一个 Web 应用形态的「教学 agent」。用户输入想学的主题后，在 25 分钟番茄钟内走完「学一个点 → 亲手做一个交付物 → 交作业 → LLM 按关键要素清单判分 → 沉淀知识卡片」闭环。不给你更多资料，逼你亲手做出来。

## API 映射（概念名 → 实际路由）

> **声明**：spec 内的概念名（`generateLesson` / `checkHomework` / `runDemo` 等 teaching agent 层方法名）= **概念名**，不等于实际 HTTP 路由；**实际端点以本表为准**。`/api/generate-lesson`、`/api/check-homework`、`/api/run-prompt(-demo)` 等旧名仅作历史别名，不再是实际路由。

| 概念名（spec / teaching agent 层） | 实际端点 | 状态 |
| --- | --- | --- |
| `runDemo(topic)` 90 秒 demo 闭环（旧别名 `/api/run-prompt`、`/api/run-prompt-demo`） | `POST /api/demo` | 已存在 |
| `checkHomework(lesson, submission)` 作业判分（旧别名 `/api/check-homework`） | `POST /api/check` | 已存在 |
| 执行提示词 / AI 助教对话（wow 时刻） | `POST /api/exec` | 已存在 |
| LLM 运行模式状态（`llm` / `demo`） | `GET /api/status` | 已存在 |
| `generateLesson(topic)` 生成课程（旧别名 `/api/generate-lesson`） | `POST /api/lesson` | **TBD** — 路由文件尚未创建（后续票证） |
| 迁移题判分（旧别名 `/api/migration`） | `POST /api/migration` | **TBD** — 路由文件尚未创建；当前迁移判分暂并入 `POST /api/check`（`migrationQuestion` / `migrationAnswer` 字段） |

## 核心边界（唯一 Seam）

**教学 agent 核心逻辑层（teachingAgent）**为全项目唯一业务 seam，纯逻辑、不依赖 React：

- `generateLesson(topic)` → 生成一节课（内部依赖可注入的 LLM 接口，测试用 fake）
- `checkHomework(lesson, submission)` → 判分：逐关键要素命中/遗漏
- `runDemo(topic)` → 90 秒 demo 闭环聚合

其余层（UI、API Route 转发）不做业务测试。

## User Stories

1. 作为零基础学习者，我想输入一个想学的主题（如"AI"），以便系统为我生成一节课。
2. 作为零基础学习者，我想在首页看到示例主题一键填充按钮，以便快速体验产品而不需要打字。
3. 作为零基础学习者，我想在首页第一屏看到产品定位标语（「我跨不过知道和做到的鸿沟，所以我把它做成了产品」），以便理解产品价值。
4. 作为零基础学习者，我想看到一个 25 分钟番茄钟倒计时和顶部时间进度条，以便明确学习节奏、不被拖堂。
5. 作为零基础学习者，我想在番茄钟期间阅读课程内容（含基础说明与示例），以便掌握一个核心知识点。
6. 作为零基础学习者，我想在学习结束后自动进入动手验证阶段，以便立即实践刚学的知识。
7. 作为零基础学习者，我想看到明确的作业要求（第一课：写出你的第一条角色提示词），以便知道要交付什么。
8. 作为零基础学习者，我想在作业输入框粘贴/填写我的交付物并提交，以便完成"做到"的闭环。
9. 作为零基础学习者，我想在提交后看到系统现场调用 LLM 执行我的提示词并展示真实效果，以便亲眼确认它有用（wow 时刻）。
10. 作为零基础学习者，我想看到判分结果按关键要素逐项标注命中/遗漏（第一课：①角色设定 ②任务描述 ③输出格式），以便知道具体差在哪。
11. 作为零基础学习者，我想收到鼓励式反馈与学习完成度提示，以便保持学习动力。
12. 作为零基础学习者，我想在通过验证后获得一张知识卡片（课程名 + 交付物摘要 + 掌握度），以便形成可见的成长轨迹。
13. 作为零基础学习者，我想在侧边栏看到所有已通过课程的知识卡片列表，以便回顾自己的学习路径。
14. 作为零基础学习者，我想在学习到一半刷新页面时课程内容不丢失、不重复生成，以便节省时间与费用。
15. 作为零基础学习者，我想学完第一课后能点"下一课"继续学习第二课，以便不被死路卡住。
16. 作为评审/演示者，我想用 60~90 秒跑完"学一念一练一验"完整闭环，以便快速评估产品。
17. 作为评审，我想在 LLM 调用失败时看到优雅降级文案和重试按钮而不是红屏报错，以便确认产品稳定性。
18. 作为开发者，我想在本地用 Mock（假 LLM 响应）开发全部 UI 流程、只在打磨判分时切真 LLM，以便节省 API 预算。
19. 作为部署者，我想让 DeepSeek API key 仅存在于服务端环境变量，以便不泄露密钥。
20. 作为部署者，我想在部署后用手机流量实测公网链接可访问，以便确保中国大陆评审能正常打开。

## Implementation Decisions

- **技术栈**：Next.js（React）前后端一体；Next.js API Routes 转发 DeepSeek 请求（key 仅存服务端）；无数据库（种子课程打包进代码、课程内容+用户进度存 localStorage）。
- **模块划分**：
  - `teachingAgent` 核心逻辑层（唯一 seam）：`generateLesson(topic)`、`checkHomework(lesson, submission)`、`runDemo(topic)`，LLM 以可注入接口形式依赖（测试注入 fake）。
  - UI 层：番茄钟组件、课程展示、作业表单、判分结果、知识卡片侧边栏。
  - API 层：薄转发，不做业务逻辑。实际路由见上文「API 映射」表：`/api/demo`（demo 闭环）、`/api/check`（判分）、`/api/exec`（执行提示词/教学对话）、`/api/status`（运行模式状态）；`/api/lesson`、`/api/migration` 待建（TBD）。旧名 `/api/generate-lesson`、`/api/check-homework`、`/api/run-prompt` 仅作概念别名。
- **内容策略（B 方案）**：固定模板 + LLM 填充；第一课「写出你的第一条角色提示词」为手工打磨种子内容，LLM 只做适配与追问。
- **判分契约**：判分结果为逐要素结构 `{ element, hit: boolean, feedback }[]`；第一课要素：①角色设定 ②任务描述 ③输出格式；任一缺失则反馈指出并允许重交。
  - **记录（ticket 31）**：契约 #1（判分口径）仅记载「逐要素结构语义判分」；实际 `POST /api/check` 存在双判分路径——有 LLM key 走 `checkHomework` 语义判分，无 key 走 `checkHomeworkRuleBased` 规则判分（关键词命中），响应统一包为 `{ check: ... }`；且该路由同时承载迁移题判分（`migrationQuestion` / `migrationAnswer` 字段）。以上差异仅记录，不展开实现。
- **demo 聚合**：`runDemo(topic)` 提供 90 秒闭环（示例主题一键填充 + 即时判分），评审可全程无等待；配置 LLM key 时课程走真实 LLM（失败自动 contentSeed 兜底），无 key 时确定性 fake 保演示不失真。
  - **记录（ticket 31）**：当前 `POST /api/demo` 实现为确定性快路径——素材库课程由人工 `contentSeed` 兜底、判分用正确样例全命中，不触发真实 LLM 调用（LLM 能力保留在 `/api/exec` 与 `/api/check`）；与上文「配置 LLM key 时课程走真实 LLM」存在差异。以上差异仅记录，不展开实现。
- **数据模型**：`Lesson { id, title, topic, content, homework, elements[], nextLessonId }`；`KnowledgeCard { lessonId, title, summary, mastery, completedAt }`。
- **Mock 优先**：开发期后端用假响应（写死 JSON）测试 UI 流程；仅 D4（判分打磨）与 D5（demo 测试）切真 DeepSeek。
- **部署**：Vercel（环境变量 DEEPSEEK_API_KEY）；若国内不可达，降级国内轻量服务器 IP:端口 或 EdgeOne Pages（免备案）。

## Testing Decisions

- **好测试的定义**：只测外部行为（教学 agent 的输入→输出契约），不测实现细节。
- **被测模块**：仅 `teachingAgent` 核心逻辑层（唯一 seam）。UI 与 API 转发层不做业务测试。
- **测试策略**：所有测试跑在 fake LLM 上（零 API 成本）；覆盖 `generateLesson` 返回符合模板结构的课程、`checkHomework` 对 3 要素命中/遗漏的判定、`runDemo` 聚合流程正确性。
- **Prior art**：本项目为新项目，无既有测试；采用 vitest + TypeScript 作为起点。

## Out of Scope

- 多 Agent 编排平台（已放弃方向）。
- 用户账号 / 多端同步 / 云端进度（localStorage 仅本地）。
- 真实数据库与后端持久化。
- 移动端 App / 小程序 / 插件 / CLI 形态（仅 Web）。
- 支付、会员、商业化。
- 主题覆盖全部知识领域（仅以"学 AI"第一课种子内容开篇，其余主题由模板+LLM 通用生成）。

## Further Notes

- 项目定位口号（首页第一屏）：「我跨不过知道和做到的鸿沟，所以我把它做成了产品。」
- 提交三件套：公网访问链接 + 作品名称/描述 + 封面图/作品快照（运行说明文档可选）。
- 截止策略：按 8/8 24:00 前提交执行（保守，避免 8/9 截止日风险）。
- 风险：Vercel 国内可达性（D1 手机流量实测）、LLM 生成跑偏（B 方案约束）、判分不可靠（3 要素清单）、预算（Mock 优先）、评审打开时的 LLM 冷启动（loading + 优雅降级 + 重试）。
</｜｜DSML｜｜>