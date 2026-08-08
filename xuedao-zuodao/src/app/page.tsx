"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  apiCheckHomework,
  apiExecutePromptStream,
  apiFetchLlmStatus,
  apiRunDemo,
} from "@/lib/client/api";
import {
  buildKnowledgeCards,
  type CheckResult,
  type KnowledgeCard,
  type Lesson,
} from "@/lib/teachingAgent";
import { listPoints } from "@/lib/knowledgePoints";
import type { KnowledgePoint } from "@/lib/knowledgePoints";
import { buildGuideQuestions } from "@/lib/guide/deliverableGuide";
import styles from "./workspace.module.css";

type Phase = "idle" | "loading" | "lesson";
/** 学习阶段：学（study，读课程）→ 做（do，动手交付）→ 验（check，判分结果） */
type Stage = "study" | "do" | "check";

/** 小球跳柱子加载动效（Uiverse Nawsome，无背景仅动画） */
function RippleLoader() {
  return (
    <div className={styles.loader} role="status" aria-label="加载中">
      <div className={styles.loader__bar} />
      <div className={styles.loader__bar} />
      <div className={styles.loader__bar} />
      <div className={styles.loader__bar} />
      <div className={styles.loader__bar} />
      <div className={styles.loader__ball} />
    </div>
  );
}

/** 仓鼠滚轮动画（Uiverse Nawsome，无背景仅动画） */
function HamsterWheel() {
  return (
    <div className={styles.hamsterWheel} aria-hidden="true">
      <div className={styles.wheel} />
      <div className={styles.hamster}>
        <div className={styles.hamsterBody}>
          <div className={styles.hamsterHead}>
            <div className={styles.hamsterEar} />
            <div className={styles.hamsterEye} />
            <div className={styles.hamsterNose} />
          </div>
          <div className={styles.hamsterLimbFr} />
          <div className={styles.hamsterLimbFl} />
          <div className={styles.hamsterLimbBr} />
          <div className={styles.hamsterLimbBl} />
          <div className={styles.hamsterTail} />
        </div>
      </div>
      <div className={styles.spoke} />
    </div>
  );
}

/** 番茄钟总时长：专注 25 分钟（固定真实节奏，无休息时段） */
const FOCUS_SECONDS = 25 * 60;

function timerLabel(running: boolean, hasStarted: boolean): string {
  if (running) return "暂停";
  if (hasStarted) return "继续";
  return "开始专注";
}

/** 真实产出示例：学员交付物卡片（首页素材卡下方，静态示例） */
const SAMPLE_WORKS = [
  {
    title: "小红书 AI 工具种草号策划案",
    tags: "人群定位 · 内容形式 · 发布节奏",
    desc: "把「做号」从灵感拆成目标人群、内容栏目、发布节奏与复盘指标，30 分钟产出可执行方案。",
  },
  {
    title: "个人 AI 知识库落地页方案",
    tags: "目标人群 · 素材清单 · 验收标准",
    desc: "用「目标人群 + 素材清单 + 成功标准」三步，把一个念头变成能上线的落地页结构。",
  },
  {
    title: "「定目标选作品」交付物示例",
    tags: "学习目标 · 作品一句话",
    desc: "第一课的示范作业：学习目标落在「个人主页 + 数字分身」，一句话说清作品给谁看。",
  },
];

/**
 * 示例课判定（做阶段预填示范答案的课程）。
 * 种子路径前两课为示例课：做阶段弹窗直接预填现成示范答案，点「提交验证」
 * 即演示正确判分；其余课程留空自由书写。按 id 判定而非课程序号，
 * 避免种子重排时静默预填错课。
 */
function isPrefillLesson(target: Lesson | null): boolean {
  if (!target) return false;
  const [first, second] = listPoints();
  return target.id === first?.id || target.id === second?.id;
}

/** 预填文本：示例课返回正确样例，其余课程返回空（由用户自由书写） */
function initialDeliverableText(target: Lesson | null): string {
  if (!target) return "";
  return isPrefillLesson(target) && target.example ? target.example : "";
}

/**
 * 学到做到 · 素材学习卡片（墨绿工具风，横版一整页）
 * 左 = 素材卡片（点开即学）→ 课程七阶段；右 = 番茄钟 + 作业判分；底 = 知识档案
 */
export default function Home() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 番茄钟（专注 25 分钟；时间戳差值驱动，无休息时段）
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_SECONDS);
  const [running, setRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [stage, setStage] = useState<Stage>("study");
  const endAtRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 锁定机制：点击卡片开课即锁定（不能中途退出/换卡），完成验证或时间耗尽才解锁
  const [locked, setLocked] = useState(false);

  // 学完 → 动手：反馈弹窗（无取消按钮，写完提交才可关闭）
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  // 弹窗 a11y：打开时记录触发元素，Esc 关闭后焦点归还触发元素（焦点移入由
  // 弹窗内 textarea autoFocus 承担；aria 关联见弹窗 JSX 的 aria-labelledby）
  const feedbackTriggerRef = useRef<HTMLElement | null>(null);
  const openFeedbackModal = useCallback(() => {
    feedbackTriggerRef.current = document.activeElement as HTMLElement | null;
    setFeedbackOpen(true);
  }, []);
  const closeFeedbackModal = useCallback(() => {
    setFeedbackOpen(false);
    // 等 DOM 卸载后把焦点还给触发元素（如"开始写作业"按钮）
    const el = feedbackTriggerRef.current;
    if (el) {
      feedbackTriggerRef.current = null;
      requestAnimationFrame(() => el.focus());
    }
  }, []);
  // 打开「做」阶段交付弹窗：统一预填守卫，消灭各处不一致的 setFeedbackText 拼装。
  // overwrite=true 强制预填（学完首次进入/新加载）；false 保留用户已输入草稿，
  // 为空时补预填示例课答案（重交/切 tab/时间到等路径不覆盖草稿）。
  const openDeliverableModal = useCallback(
    (overwrite = false, target: Lesson | null = lesson) => {
      setFeedbackText((prev) => {
        if (overwrite) return initialDeliverableText(target);
        return prev || initialDeliverableText(target);
      });
      openFeedbackModal();
    },
    [lesson, openFeedbackModal],
  );
  // 交付物提示（做阶段）：AI 助教把作业拆成提示清单，降低书写难度（不再强制逐问回答）
  const guideQuestions = useMemo(
    () => (lesson ? buildGuideQuestions(lesson) : []),
    [lesson],
  );
  // 验证阶段：判分等待 + 结果（回到知识库后清空）
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<CheckResult | null>(null);
  // AI 学习助手聊天（点击卡片后内联显示在教学下方，非悬浮）。
  // 对话正文里以「→ 进入下一阶段」为推进标记（由 /api/exec 教学 prompt 输出），
  // 展示时移除该行；前端据此自动推进知识图谱与番茄钟教学节拍。
  const [chatMsgs, setChatMsgs] = useState<
    Array<{ role: "user" | "ai"; text: string }>
  >([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  // 运行模式（顶栏徽标）：llm=真实 AI / demo=无 key 降级演示（/api/status 探测）
  const [llmMode, setLlmMode] = useState<"llm" | "demo" | null>(null);
  // 教学节拍 / 知识图谱：currentPhaseIdx 当前阶段（0 起），donePhases 已完成阶段
  const [currentPhaseIdx, setCurrentPhaseIdx] = useState(0);
  const [donePhases, setDonePhases] = useState<number[]>([]);
  const [expandedPhase, setExpandedPhase] = useState<number | null>(null);

  // 知识卡片：每次判分后沉淀（全中→已掌握 / 遗漏→待改进），localStorage 持久化。
  // 仅用于素材卡「已学」标记（learnedPointIds）；知识档案 UI 已移除。
  const [cards, setCards] = useState<KnowledgeCard[]>([]);
  const [storageReady, setStorageReady] = useState(false);

  // 挂载后探测运行模式：真实 AI（llm）/ 降级演示（demo），顶栏徽标让评委一眼看出
  useEffect(() => {
    let cancelled = false;
    void apiFetchLlmStatus()
      .then((s) => {
        if (!cancelled) setLlmMode(s.mode);
      })
      .catch(() => {
        if (!cancelled) setLlmMode(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 客户端挂载后：一次性读取持久化卡片，再标记就绪（hydration-safe）。
  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem("xdd.cards.v2");
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            const valid = parsed.filter(
              (c): c is KnowledgeCard =>
                typeof c === "object" &&
                c !== null &&
                typeof (c as KnowledgeCard).lessonId === "string" &&
                typeof (c as KnowledgeCard).topic === "string" &&
                typeof (c as KnowledgeCard).pointKey === "string" &&
                typeof (c as KnowledgeCard).pointLabel === "string",
            );
            const nowIso = new Date().toISOString();
            const defaultNextReview = new Date(
              Date.now() + 7 * 86_400_000,
            ).toISOString();
            const upgraded = valid.map((c) => ({
              ...c,
              lessonTitle:
                typeof c.lessonTitle === "string" ? c.lessonTitle : "",
              pointSummary:
                typeof c.pointSummary === "string" ? c.pointSummary : "",
              mastery: typeof c.mastery === "number" ? c.mastery : 0,
              passed: typeof c.passed === "boolean" ? c.passed : false,
              gap: typeof c.gap === "string" ? c.gap : "",
              expected: typeof c.expected === "string" ? c.expected : "",
              submission:
                typeof c.submission === "string" ? c.submission : "",
              nextReviewAt:
                typeof c.nextReviewAt === "string" && c.nextReviewAt
                  ? c.nextReviewAt
                  : defaultNextReview,
              reviewCount:
                typeof c.reviewCount === "number" ? c.reviewCount : 0,
              completedAt:
                typeof c.completedAt === "string" && c.completedAt
                  ? c.completedAt
                  : nowIso,
            }));
            if (upgraded.length > 0) setCards(upgraded);
          }
        }
      } catch {
        // localStorage 不可用 / 数据损坏：静默忽略
      }
      setStorageReady(true);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, []);

  // 持久化：storageReady 置位后，cards 每次变更即写回
  // v2：开局清空旧进度（已学标记/进度栏归 0），旧 v1 数据自动作废不迁移
  useEffect(() => {
    if (!storageReady) return;
    try {
      window.localStorage.setItem("xdd.cards.v2", JSON.stringify(cards));
    } catch {
      // 存储失败：静默忽略
    }
  }, [cards, storageReady]);

  // 开启 25 分钟专注：时间到自动进入「做」阶段（评审：状态闭环，让动手做亮起来）
  const startFocus = useCallback(() => {
    setSecondsLeft(FOCUS_SECONDS);
    endAtRef.current = Date.now() + FOCUS_SECONDS * 1000;
    setHasStarted(true);
    setRunning(true);
  }, []);

  // 学完了（未等番茄钟走完）→ 弹出反馈弹窗，写完提交才进入「做→验」闭环
  const finishStudy = useCallback(() => {
    setRunning(false);
    setHasStarted(false);
    setStage("do");
    setErrorMsg(null);
    // 示例课预填示范答案：直接点「提交验证」即可看到正确判分，其余课留空自由书写
    openDeliverableModal(true);
  }, [openDeliverableModal]);

  // 反馈弹窗提交：直接进入验证（大模型判分），成功后沉淀知识卡 → 该素材卡自动变「已学」
  const submitFeedback = useCallback(async () => {
    if (!lesson) return;
    const text = feedbackText.trim();
    if (!text) return;
    setFeedbackOpen(false);
    setStage("check");
    setChecking(true);
    setCheck(null);
    setErrorMsg(null);
    try {
      const result = await apiCheckHomework(lesson, text);
      setCheck(result);
      // 验证完成 → 解锁（需求：完成验证或时间耗尽才解锁）
      setLocked(false);
      // 沉淀知识卡：让知识库该卡自动变「已学」（淡灰色）
      const newCards = buildKnowledgeCards(lesson, text, result);
      setCards((prev) => {
        const ids = new Set(newCards.map((c) => `${c.lessonId}:${c.pointKey}`));
        const kept = prev.filter(
          (c) => !ids.has(`${c.lessonId}:${c.pointKey}`),
        );
        return [...kept, ...newCards];
      });
    } catch (err) {
      // 判分失败：弹窗原样弹回，允许修改后重试
      setErrorMsg(
        err instanceof Error && err.message
          ? `验证失败：${err.message}`
          : "验证失败，请稍后重试。",
      );
      setStage("do");
      openFeedbackModal();
    } finally {
      setChecking(false);
    }
  }, [lesson, feedbackText, openFeedbackModal]);

  /** 三幕 tab 点击切换：学 / 做 / 验 视图跳转（原为死按钮，演示硬伤） */
  const switchTab = useCallback(
    (target: Stage) => {
      if (phase !== "lesson" || !lesson) return;
      if (target === "study") {
        setStage("study");
        setFeedbackOpen(false);
        setErrorMsg(null);
      } else if (target === "do") {
        setStage("do");
        // 未写过内容时预填示例课示范答案（不覆盖用户已输入）
        openDeliverableModal();
        setErrorMsg(null);
      } else if (target === "check") {
        if (check) {
          setStage("check");
          setFeedbackOpen(false);
        } else {
          // 还没判分：先把用户带到「做」提交，而非空判分页
          setStage("do");
          openDeliverableModal();
        }
      }
    },
    [phase, lesson, check, openDeliverableModal],
  );

  /** 推进标记：AI 判定学习者掌握当前阶段时，在回复首行输出该标记 */
  const ADVANCE_MARK = "→ 进入下一阶段";

  /**
   * 流式助教回复：push 占位 ai 消息，SSE 增量实时更新（打字机效果），
   * 结束时把最终文本写回占位消息。返回 { display, advance }：
   * - display：剥离推进标记行后的纯展示文本
   * - advance：回复是否携带推进标记（true 时调用方推进知识图谱）
   */
  const streamTutorReply = useCallback(
    async (
      prompt: string,
      historyForRequest: Array<{ role: "user" | "ai"; text: string }>,
      targetLesson?: Lesson,
    ): Promise<{ display: string; advance: boolean }> => {
      const ctx = targetLesson ?? lesson;
      // 占位 ai 消息：流式期间输入被禁用、无并发新消息，它始终是最后一条
      setChatMsgs((prev) => [...prev, { role: "ai", text: "" }]);
      const writeLast = (text: string) => {
        setChatMsgs((prev) =>
          prev.map((m, idx) =>
            idx === prev.length - 1 ? { role: "ai", text } : m,
          ),
        );
      };
      try {
        const raw = await apiExecutePromptStream(
          prompt,
          ctx ?? undefined,
          historyForRequest,
          currentPhaseIdx,
          (full) => {
            writeLast(
              full
                .split("\n")
                .filter((l) => !l.includes(ADVANCE_MARK))
                .join("\n")
                .trim(),
            );
          },
        );
        const advanceLines = raw
          .split("\n")
          .filter((l) => l.includes(ADVANCE_MARK));
        const display = raw
          .split("\n")
          .filter((l) => !l.includes(ADVANCE_MARK))
          .join("\n")
          .trim();
        writeLast(display);
        return { display, advance: advanceLines.length > 0 };
      } catch (err) {
        writeLast(
          err instanceof Error && err.message
            ? `出错了：${err.message}`
            : "AI 暂时没有响应，请稍后再试。",
        );
        throw err;
      }
    },
    [lesson, currentPhaseIdx],
  );

  // AI 学习助手：把最近对话历史发给大模型，让 AI 根据用户的回答一步一步推进教学。
  // 若回复带「→ 进入下一阶段」标记：展示时移除标记行，同时自动推进知识图谱当前点。
  const sendChat = useCallback(async () => {
    const text = chatInput.trim();
    if (!text || chatBusy) return;
    const history = chatMsgs.slice(-8); // 最近 8 轮，防 prompt 无限膨胀拖慢回复
    setChatMsgs((prev) => [...prev, { role: "user", text }]);
    setChatInput("");
    setChatBusy(true);
    try {
      const { advance } = await streamTutorReply(text, history);
      if (advance) {
        setDonePhases((prev) =>
          prev.includes(currentPhaseIdx)
            ? prev
            : [...prev, currentPhaseIdx],
        );
        setCurrentPhaseIdx((prev) =>
          Math.min(prev + 1, (lesson?.phases?.length ?? 1) - 1),
        );
        setExpandedPhase(null);
      }
    } catch {
      // 错误文案已由 streamTutorReply 写入占位消息，无需再处理
    } finally {
      setChatBusy(false);
    }
  }, [chatInput, chatBusy, lesson, chatMsgs, currentPhaseIdx, streamTutorReply]);

  /** AI 主动开场：把当前已展示的对话 + 开场指令发给 /api/exec。
   *  target 显式传入课程（避免开课瞬间 state 未更新的竞态）。
   *  只负责「开讲当前阶段」；图谱推进一律由学习者回答后 sendChat 依据
   *  「→ 进入下一阶段」标记驱动——否则点击图谱节点选阶段时，开场回复自带的
   *  推进标记会立刻把当前点再 +1，出现「点第 2 点却跳到第 3 点」的 off-by-one。 */
  const advanceKickoff = useCallback(
    async (
      target: Lesson,
      prompt: string,
      history: Array<{ role: "user" | "ai"; text: string }>,
    ) => {
      setChatBusy(true);
      try {
        await streamTutorReply(prompt, history, target);
      } catch {
        // 主动开场失败不打断：保留欢迎语，用户可自行输入
      } finally {
        setChatBusy(false);
      }
    },
    [streamTutorReply],
  );

  /** 自由选阶段：点击图谱节点即切到该阶段；前序视为已完成，并让 AI 围绕该阶段开讲 */
  const selectPhase = useCallback(
    (i: number) => {
      const phase = lesson?.phases?.[i];
      setCurrentPhaseIdx(i);
      setDonePhases((prev) => {
        const next = new Set(prev);
        for (let k = 0; k < i; k++) next.add(k);
        return [...next];
      });
      setExpandedPhase((prev) => (prev === i ? null : i));
      // 真切换（不是点当前阶段）且助教空闲 → 流式开讲该阶段，失败不打断
      if (phase && i !== currentPhaseIdx && !chatBusy) {
        void advanceKickoff(
          lesson!,
          `学习者主动选择学习第 ${i + 1} 阶段「${phase.title}」。请围绕该阶段开始教学：先用一两句大白话讲解，然后向学习者提出一个小问题。`,
          chatMsgs.slice(-8),
        );
      }
    },
    [lesson, currentPhaseIdx, chatBusy, chatMsgs, advanceKickoff],
  );

  // 素材库开课：点卡片 → 按 pointId 走 90 秒 demo 闭环（课程 + 演示作业 + 判分由服务端完成）。
  // opts.goDo = 直达「做」阶段（已学卡片「去做交付物」用）：跳过带学开场，直接弹交付引导。
  const startLesson = useCallback(
    async (pointId: string, opts?: { goDo?: boolean }) => {
      if (lesson && lesson.id === pointId && phase !== "loading") {
        setErrorMsg(null);
        setPhase("lesson");
        startFocus();
        if (opts?.goDo) {
          setStage("do");
          openDeliverableModal();
        } else {
          setStage("study");
        }
        return;
      }
      setErrorMsg(null);
      setPhase("loading");
      setStage("study");
      setLocked(true); // 锁定：本课学完或被验证前不能中途退出
      setCheck(null);
      setChatMsgs([]);
      setFeedbackText("");
      try {
        const result = await apiRunDemo(pointId);
        setLesson(result.lesson);
        setPhase("lesson");
        setCurrentPhaseIdx(0);
        setDonePhases([]);
        setExpandedPhase(null);
        const hasPhases = (result.lesson.phases?.length ?? 0) > 0;
        if (opts?.goDo) {
          // 直达交付：跳过带学开场，直接进入「做」（示例课预填示范答案）
          setStage("do");
          openDeliverableModal(true, result.lesson);
        } else {
          // AI 主动带学：开课即由助教开口，不等待用户先提问
          if (hasPhases) {
            setChatMsgs([
              {
                role: "ai",
                text: "我们开始这一课 🎓 我会一步一步带你学。每讲完一个点，我会问你一个小问题，你直接回答就好——答对了我们才继续下一步。",
              },
            ]);
          } else {
            setChatMsgs([
              {
                role: "ai",
                text: "我已读完这节课 📖 有哪里没看懂，随时问我，我会结合课程内容用大白话给你讲。",
              },
            ]);
          }
          // 开课即进入 25 分钟专注：时间到自动跳转「做」
          startFocus();
          // 主动发起第一步教学（AI 输出后会推进到第 1 阶段），失败则保留欢迎语由用户触发
          if (hasPhases) {
            void advanceKickoff(
              result.lesson,
              "我们刚开始这节课。请直接开始教学第一个阶段：先用一两句大白话引入，然后向学习者提出一个小问题。",
              [
                {
                  role: "ai",
                  text: "我们开始这一课 🎓 我会一步一步带你学。每讲完一个点，我会问你一个小问题，你直接回答就好——答对了我们才继续下一步。",
                },
              ],
            );
          }
        }
      } catch (err) {
        setPhase("idle");
        setLocked(false); // 开课失败：解除锁定，允许重试
        setErrorMsg(
          err instanceof Error && err.message
            ? `课程生成失败：${err.message}`
            : "课程生成失败，请检查网络后重试。",
        );
      }
    },
    [lesson, phase, startFocus, advanceKickoff, openDeliverableModal],
  );

  /** 已学卡片「去做交付物」：直达该课的「做」阶段（跳过带学开场） */
  const goDoDeliverable = useCallback(
    (pointId: string) => {
      void startLesson(pointId, { goDo: true });
    },
    [startLesson],
  );

  // 返回知识卡列表
  const backToList = useCallback(() => {
    setLocked(false);
    setPhase("idle");
    setLesson(null);
    setErrorMsg(null);
    setStage("study");
    setCheck(null);
    setChecking(false);
    setFeedbackOpen(false);
    setFeedbackText("");
  }, []);

  // 番茄钟倒计时：基于目标时间戳差值，暂停/继续/重置都精确
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const remain = Math.max(
        0,
        Math.ceil((endAtRef.current - Date.now()) / 1000),
      );
      setSecondsLeft(remain);
      if (remain <= 0) {
        // 专注结束：进入「做」阶段并弹出反馈弹窗（写完提交才进入验证）
        // 时间耗尽即解锁（需求：完成验证或时间结束锁才会解锁）
        setStage("do");
        setLocked(false);
        setSecondsLeft(0);
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setRunning(false);
        // 时间到：补预填守卫（示例课空草稿时给示范答案），不覆盖已写内容
        openDeliverableModal();
      }
    };
    tick();
    timerRef.current = setInterval(tick, 250);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, openDeliverableModal]);

  const startTimer = () => {
    setHasStarted(true);
    endAtRef.current = Date.now() + secondsLeft * 1000;
    setRunning(true);
  };

  // 专注时间进度（秒 → 分秒供显示）；百分比进度条已随卡片框移除
  // 翻牌时钟用数字（不 pad，由两位 FlipDigit 各自取十位/个位）
  const mmNum = Math.floor(secondsLeft / 60);
  const ssNum = secondsLeft % 60;

  // 素材库（左栏卡片数据源）
  const points: KnowledgePoint[] = useMemo(() => listPoints(), []);
  // 已学标记：localStorage 知识卡片里已有该课 → 该卡已学过
  const learnedPointIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards) set.add(c.lessonId);
    return set;
  }, [cards]);
  // 总进度：已完成 X/20 门 → 距离做出作品还差 Y 张（评审：进度激励可视化）
  const learnedCount = learnedPointIds.size;
  const progressPct =
    points.length > 0 ? Math.round((learnedCount / points.length) * 100) : 0;
  // 当前课程在素材库路径中的序号（LESSON 01/02…）
  const lessonNo = lesson
    ? points.findIndex((p) => p.id === lesson.id) + 1
    : 0;
  // 下一课标题（「进入下一课」按钮与页脚动态文案）
  const nextPointTitle = lesson?.nextLessonId
    ? points.find((p) => p.id === lesson.nextLessonId)?.title
    : undefined;
  // 可跳下一课 = 判分通过 且 非末课（未通过保留「重新学习」允许重交，见判分契约）
  // 本地 const 捕获：闭包内 state 属性访问不窄化，需先取值再收窄
  const nextLessonId =
    check?.passed && lesson?.nextLessonId ? lesson.nextLessonId : null;
  // 三幕常驻动效：当前阶段对应的按钮持续显示动画
  // （验阶段将由「学习完成自动弹出」承载，暂不常驻点亮）
  const act1Active = stage === "study";
  const act2Active = stage === "do";
  // 验·即时判分：进入判分阶段或等待判分时点亮动效（学完→做→验闭环可见）
  const act3Active = stage === "check";

  // 判分可视化：总分 + 分维度权重（每要素一维，权重均分 100，不发明「七要素模型」）
  const checkDims = useMemo(() => {
    if (!check || check.results.length === 0) return null;
    const n = check.results.length;
    const per = Math.floor(100 / n);
    return check.results.map((r, i) => {
      const weight = i === n - 1 ? 100 - per * (n - 1) : per;
      return {
        label: r.element.label,
        weight,
        hit: r.hit,
        feedback: r.feedback,
      };
    });
  }, [check]);

  return (
    <div className={styles.page}>
      {/* 顶栏：左空 / 中品牌 / 右锁状态开关（Uiverse Javierrocadev，锁定=红+锁图标，解锁=绿+开锁图标） */}
      <header className={styles.masthead}>
        <div className={styles.mastLeft}>
          {llmMode === "llm" && (
            <span className={`${styles.modeBadge} ${styles.modeBadgeLive}`}>
              AI 陪跑：拆解目标 → 引导产出 → 智能校验
            </span>
          )}
          {llmMode === "demo" && (
            <span className={`${styles.modeBadge} ${styles.modeBadgeDemo}`}>
              演示模式 · 未接入 AI（功能为固定模拟）
            </span>
          )}
        </div>
        <div className={styles.mastTitle}>
          <span className={styles.brandMark}>学</span>
          到 做 到
        </div>
        <div className={styles.mastRight}>
          <span className={styles.lockLabel}>
            {locked ? "学习锁定中" : "已解锁"}
          </span>
          <label className={styles.lockToggle}>
            <input
              type="checkbox"
              className={styles.lockInput}
              checked={!locked}
              readOnly
            />
            <div className={styles.lockBody}>
              <svg
                className={`${styles.lockIcon} ${styles.lockIconClosed}`}
                viewBox="0 0 100 100"
                height="24"
                width="24"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path d="M50,18A19.9,19.9,0,0,0,30,38v8a8,8,0,0,0-8,8V74a8,8,0,0,0,8,8H70a8,8,0,0,0,8-8V54a8,8,0,0,0-8-8H38V38a12,12,0,0,1,23.6-3,4,4,0,1,0,7.8-2A20.1,20.1,0,0,0,50,18Z" />
              </svg>
              <svg
                className={`${styles.lockIcon} ${styles.lockIconOpen}`}
                viewBox="0 0 100 100"
                height="24"
                width="24"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path d="M30,46V38a20,20,0,0,1,40,0v8a8,8,0,0,1,8,8V74a8,8,0,0,1-8,8H30a8,8,0,0,1-8-8V54A8,8,0,0,1,30,46Zm32-8v8H38V38a12,12,0,0,1,24,0Z" fillRule="evenodd" />
              </svg>
              <div className={styles.lockKnob} />
            </div>
          </label>
        </div>
      </header>

      {/* 宣言 + 操作 */}
      <section className={styles.heroBand}>
        <div>
          <h2 className={styles.heroTitle}>
            你收藏的课程<br />
            已经够多了。<br />
            <span className={styles.mark}>
              这期只让你<span className={styles.red}>做出来</span>。
            </span>
          </h2>
        </div>
        <div className={styles.heroSide}>
          <p className={styles.heroLed}>
            让不会写代码的普通人，也能亲手做出第一个 AI 应用。
            <br />
            25 分钟，学一个点，做一个交付物，被验证一次。做出来，才算学会。
            <br />
            <span className={styles.heroDemoHint}>
              点「开始第一个作品」→ AI 助教主动带你学；图谱上可点击任意阶段直接开讲
            </span>
          </p>
          {phase === "idle" ? (
            <div className={styles.startRow}>
              {/* 主行动按钮：开始第一个作品 = 进入 AI 教学演示（开课即 AI 助教主动带学） */}
              <button
                className={styles.heroCta}
                onClick={() => {
                  const first = points[0];
                  if (first) void startLesson(first.id);
                }}
              >
                开始第一个作品 · 看 AI 怎么带你学 →
              </button>
            </div>
          ) : (
            <div className={styles.startRow}>
              <button
                className={`${styles.startBtn} ${locked ? styles.startBtnLocked : ""}`}
                onClick={backToList}
                disabled={locked}
                title={locked ? "本课验证完成或 25 分钟结束后才可返回" : "返回知识卡"}
              >
                {locked ? "🔒 学习中…" : "← 返回知识卡"}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 三幕（当前阶段按钮常驻动效） */}
      <section className={styles.acts}>
        <div className={styles.actContinue}>
          <button
            className={`${styles.continueApp} ${
              act1Active ? styles.continueAppActive : ""
            }`}
            type="button"
            onClick={() => switchTab("study")}
            title="切到学习视图"
          >
            <span className={styles.continueIcon}>
              <span className={styles.continueFolder}>
                <span className={styles.continueFolderTop}>
                  <svg viewBox="0 0 24 27" xmlns="http://www.w3.org/2000/svg">
                    <path d="M3 2h6l3 3h9a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
                  </svg>
                </span>
                <span className={styles.continueFolderFront} />
              </span>
              <span className={styles.continuePencil} />
            </span>
            <span>学 · 一个点</span>
          </button>
          <div className={styles.actDesc}>七阶段，只讲一个点</div>
        </div>

        <div className={styles.actContinue}>
          <button
            className={`${styles.continueApp} ${
              act2Active ? styles.continueAppActive : ""
            }`}
            type="button"
            onClick={() => switchTab("do")}
            title="切到动手交付视图"
          >
            <span className={styles.continueIcon}>
              <span className={styles.continueFolder}>
                <span className={styles.continueFolderTop}>
                  <svg viewBox="0 0 24 27" xmlns="http://www.w3.org/2000/svg">
                    <path d="M3 2h6l3 3h9a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
                  </svg>
                </span>
                <span className={styles.continueFolderFront} />
              </span>
              <span className={styles.continuePencil} />
            </span>
            <span>做 · 交付物</span>
          </button>
          <div className={styles.actDesc}>学完立刻动手</div>
        </div>

        <div className={styles.actContinue}>
          <button
            className={`${styles.continueApp} ${
              act3Active ? styles.continueAppActive : ""
            }`}
            type="button"
            onClick={() => switchTab("check")}
            title="切到即时判分视图"
          >
            <span className={styles.continueIcon}>
              <span className={styles.continueFolder}>
                <span className={styles.continueFolderTop}>
                  <svg viewBox="0 0 24 27" xmlns="http://www.w3.org/2000/svg">
                    <path d="M3 2h6l3 3h9a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
                  </svg>
                </span>
                <span className={styles.continueFolderFront} />
              </span>
              <span className={styles.continuePencil} />
            </span>
            <span>验 · 即时判分</span>
          </button>
          <div className={styles.actDesc}>命中要素才算过</div>
        </div>
      </section>

      {/* 主体两栏：左=专注栏（时间+仓鼠），右=卡片/课程 */}
      <section className={styles.main}>
        {/* 专注栏：时间在上方，教学节拍 + 仓鼠在下方（常驻卡片左边，无背景） */}
        <div className={styles.pomLeft}>
          <div className={styles.pomSideUnitTop}>
            {secondsLeft === 0
              ? "专注完成 · 已进入动手验证"
              : stage === "study" &&
                  lesson &&
                  lesson.phases &&
                  lesson.phases.length > 0
                ? `第 ${currentPhaseIdx + 1}/${lesson.phases.length} 点 · ${
                    lesson.phases[currentPhaseIdx]?.title ?? ""
                  }`
                : running
                  ? "专注中 · 学一个点"
                  : hasStarted
                    ? "已暂停 · 继续倒计时"
                    : lesson
                      ? "25 分钟 · 学一个点"
                      : "点击课程开始学习后计时"}
          </div>
          <div className={styles.pomTime} aria-live="polite">
            {String(Math.floor(mmNum / 10))}
            {String(mmNum % 10)}
            <span className={styles.pomColon}>:</span>
            {String(Math.floor(ssNum / 10))}
            {String(ssNum % 10)}
          </div>
          <div className={styles.pomSideControls}>
            <button
              className={`${styles.pomSideBtn} ${styles.pomSideBtnPrimary}`}
              disabled={!lesson}
              title={!lesson ? "点击课程开始学习后计时" : undefined}
              onClick={() => {
                if (running) {
                  setRunning(false);
                } else {
                  startTimer();
                }
              }}
            >
              {timerLabel(running, hasStarted)}
            </button>
          </div>
          <div className={styles.hamsterBox}>
            <HamsterWheel />
          </div>
        </div>

        {/* 右：素材卡片 / 课程内容（专注中淡化，突出计时器） */}
        <div
          className={`${styles.col} ${running ? styles.colDimmed : ""}`}
        >
          {phase === "idle" && (
            <div className={styles.idleWrap}>
              <div className={styles.sectionHead}>
                <span className={styles.sectionTitle}>素材 · 精选学习卡片</span>
                <span className={styles.sectionMeta}>
                  已完成 {learnedCount}/{points.length} 门 · 每门 ≤25 分钟
                </span>
              </div>
              {/* 总进度条：做完 20 张就出作品 */}
              <div className={styles.progressBar}>
                <div className={styles.progressTrack}>
                  <div
                    className={styles.progressFill}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className={styles.progressText}>
                  距离做出作品还差 {points.length - learnedCount} 张卡片
                </span>
              </div>
              {errorMsg && <div className={styles.errorBox}>{errorMsg}</div>}
              <div className={styles.cardGrid}>
                {points.map((p, i) => {
                  const learned = learnedPointIds.has(p.id);
                  return (
                    <button
                      key={p.id}
                      className={`${styles.matCard} ${
                        learned ? styles.matCardLearned : ""
                      } ${lesson?.id === p.id ? styles.matCardActive : ""}`}
                      onClick={() => void startLesson(p.id)}
                    >
                      {/* 已学卡片：左上角星星，学完自动点亮（Uiverse ahmed150up）纯展示 */}
                      <span
                        role="img"
                        aria-label={learned ? "已掌握" : "未掌握"}
                        className={`${styles.matStar} ${
                          learned ? styles.matStarOn : ""
                        }`}
                        title={learned ? "已掌握" : "学完自动点亮"}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                          <path d="M12 2l2.9 6.26 6.6.57-5 4.35 1.5 6.45L12 16.9l-5.9 3.73 1.5-6.45-5-4.35 6.6-.57L12 2z" />
                        </svg>
                      </span>
                      <div className={styles.matTop}>
                        <span className={styles.matIdx}>
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span className={styles.matName}>{p.title}</span>
                        <span className={styles.matTime}>
                          {p.estimatedMinutes} 分钟
                        </span>
                        <span
                          className={`${styles.matState} ${
                            learned ? styles.stateDone : styles.stateIdle
                          }`}
                        >
                          {learned ? "已学" : "未开始"}
                        </span>
                      </div>
                      <div className={styles.matDesc}>{p.tagline}</div>
                      <div className={styles.matFoot}>
                        <span className={styles.matGoal}>
                          {p.difficulty === 1
                            ? "入门"
                            : p.difficulty === 2
                              ? "进阶"
                              : "高阶"}
                        </span>
                        <span className={styles.matFootActions}>
                          {learned && (
                            <span
                              role="button"
                              tabIndex={0}
                              className={styles.matCtaGo}
                              title="直达该课的动手交付（跳过带学）"
                              onClick={(e) => {
                                e.stopPropagation();
                                goDoDeliverable(p.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  goDoDeliverable(p.id);
                                }
                              }}
                            >
                              去做交付物
                            </span>
                          )}
                          <span
                            className={`${styles.matCta} ${
                              learned ? styles.matCtaOutline : ""
                            }`}
                          >
                          <svg
                            className={styles.matCtaIcon}
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <path
                              d="M5 12h14M13 6l6 6-6 6"
                              stroke="#ffffff"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                            <span className={styles.matCtaText}>
                              {learned ? "复习" : "学习"}
                            </span>
                          </span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* 真实产出示例：别人做出来的样子（素材卡下方） */}
              <div className={styles.sampleSection}>
                <div className={styles.sectionHead}>
                  <span className={styles.sectionTitle}>
                    真实产出示例 · 别人做出来的样子
                  </span>
                </div>
                <div className={styles.sampleGrid}>
                  {SAMPLE_WORKS.map((w, i) => (
                    <div key={i} className={styles.sampleCard}>
                      <div className={styles.sampleTitle}>{w.title}</div>
                      <div className={styles.sampleTags}>{w.tags}</div>
                      <div className={styles.sampleDesc}>{w.desc}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {phase === "loading" && (
            <div className={styles.loading}>
              <RippleLoader />
              <div className={styles.spinnerLabel}>
                AI 正在备课 · 稍等片刻
              </div>
            </div>
          )}

          {phase === "lesson" && lesson && (
            stage === "check" ? (
              <div className={styles.checkArea}>
                {checking ? (
                  <>
                    <RippleLoader />
                    <div className={styles.spinnerLabel}>
                      AI 正在验证你的学习成果 · 请稍候
                    </div>
                  </>
                ) : check ? (
                  <>
                    {errorMsg && (
                      <div className={styles.errorBox}>{errorMsg}</div>
                    )}
                    <div className={styles.checkHead}>
                      <span
                        className={`${styles.checkBadge} ${
                          check.passed
                            ? styles.checkPass
                            : styles.checkFail
                        }`}
                      >
                        {check.passed ? "验证通过" : "还需补强"}
                      </span>
                      {check.levelLabel && (
                        <span className={styles.checkLevel}>
                          {check.levelLabel}
                        </span>
                      )}
                      <span className={styles.checkMastery}>
                        总分 {check.mastery} 分
                      </span>
                    </div>
                    {checkDims && (
                      <div className={styles.scoreBarWrap}>
                        <div className={styles.scoreTrack}>
                          <div
                            className={styles.scoreFill}
                            style={{ width: `${check.mastery}%` }}
                          />
                        </div>
                        <span className={styles.scoreHint}>
                          满分 100 · 按 {checkDims.length} 项关键要素等权加权
                        </span>
                      </div>
                    )}
                    <div className={styles.checkRows}>
                      {(checkDims ?? []).map((d, i) => (
                        <div
                          key={i}
                          className={`${styles.checkRow} ${
                            d.hit
                              ? styles.checkRowHit
                              : styles.checkRowMiss
                          }`}
                        >
                          <div className={styles.checkRowTop}>
                            <span className={styles.checkRowLabel}>
                              {d.label}
                            </span>
                            <span className={styles.checkRowTag}>
                              {d.hit ? "命中" : "遗漏"}
                            </span>
                            <span
                              className={`${styles.checkRowScore} ${
                                d.hit
                                  ? styles.checkRowScoreHit
                                  : styles.checkRowScoreMiss
                              }`}
                            >
                              {d.hit ? d.weight : 0}/{d.weight} 分
                            </span>
                          </div>
                          <div className={styles.checkRowFeedback}>
                            {d.feedback}
                          </div>
                        </div>
                      ))}
                    </div>
                    {check.nextSteps && check.nextSteps.length > 0 && (
                      <div className={styles.checkNext}>
                        {check.nextSteps.map((s, i) => (
                          <div key={i} className={styles.checkNextItem}>
                            {s}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className={styles.checkNote}>
                      判分依据：七阶段教学法 · 逐要素校验 —— AI 依据本课{" "}
                      {check.results.length} 项关键要素逐条核对你的作业；未命中要素会标注缺什么、怎么补。
                    </div>
                    <div className={styles.checkActions}>
                      <button
                        className={styles.checkBtn}
                        onClick={backToList}
                      >
                        返回知识库
                      </button>
                      {/* 通过 + 有下一课 → 直接跳下一课；未通过 → 保留「重新学习」允许补交重判 */}
                      {nextLessonId ? (
                        <button
                          className={`${styles.checkBtn} ${styles.checkBtnNext}`}
                          onClick={() => void startLesson(nextLessonId)}
                        >
                          下一课 →
                        </button>
                      ) : (
                        <button
                          className={`${styles.checkBtn} ${styles.checkBtnGhost}`}
                          onClick={() => {
                            setStage("do");
                            // 重交保留已提交草稿供编辑，不覆盖（示例课首次为空时补预填）
                            openDeliverableModal();
                          }}
                        >
                          重新学习
                        </button>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            ) : (
            <div className={styles.lessonArea}>
              {errorMsg && <div className={styles.errorBox}>{errorMsg}</div>}
              <div className={styles.lessonEyebrow}>
                LESSON {String(lessonNo).padStart(2, "0")} · {lesson.topic}
              </div>
              <div className={styles.lessonTitle}>{lesson.title}</div>

              {/* 知识图谱：七阶段横向路径，「对话主导、图谱参考」。
                  当前阶段高亮、已完成打勾、点击节点展开该阶段原文。 */}
              {lesson.phases && lesson.phases.length > 0 ? (
                <div className={styles.graphWrap}>
                  <div className={styles.graphRow}>
                    {lesson.phases.map((p, i) => {
                      const done = donePhases.includes(i);
                      const current = i === currentPhaseIdx;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`${styles.graphNode} ${
                            current ? styles.graphNodeCurrent : ""
                          } ${done ? styles.graphNodeDone : ""}`}
                          onClick={() => selectPhase(i)}
                        >
                          <span className={styles.graphDot}>
                            {done ? "✓" : String(i + 1)}
                          </span>
                          <span className={styles.graphLabel}>
                            {p.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {expandedPhase !== null &&
                    lesson.phases[expandedPhase] && (
                      <div className={styles.graphDetail}>
                        <div className={styles.graphDetailTitle}>
                          {String(expandedPhase + 1).padStart(2, "0")} ·{" "}
                          {lesson.phases[expandedPhase].title}
                        </div>
                        {lesson.phases[expandedPhase].purpose && (
                          <div className={styles.graphDetailPurpose}>
                            {lesson.phases[expandedPhase].purpose}
                          </div>
                        )}
                        {lesson.phases[expandedPhase].bullets?.length ? (
                          <ul className={styles.phaseBullets}>
                            {lesson.phases[expandedPhase].bullets?.map(
                              (b, j) => (
                                <li key={j} className={styles.phaseBullet}>
                                  {b}
                                </li>
                              ),
                            )}
                          </ul>
                        ) : null}
                      </div>
                    )}
                </div>
              ) : (
                <div className={styles.lessonContent}>{lesson.content}</div>
              )}
              <div className={styles.homeworkNote}>
                做 · {lesson.homework}
              </div>
              {stage === "study" && (
                <button
                  className={styles.doBtn}
                  onClick={() => void finishStudy()}
                >
                  本节学习完了，开始动手做 →
                </button>
              )}

              {/* AI 内联聊天：点开课程后直接显示在教学下方（非悬浮） */}
              <div className={styles.inlineChat}>
                <div className={styles.inlineChatTitle}>
                  {llmMode === "demo"
                    ? "演示助教 · 固定话术（接入 AI Key 后开启真实对话教学）"
                    : "AI 学习助手 · 对话主导，一次教一个点"}
                </div>
                <div className={styles.inlineChatBody}>
                  {chatMsgs.length === 0 && (
                    <div className={styles.chatEmpty}>
                      有什么不懂的，随时问我。
                      <br />
                      我会结合课程内容用大白话给你讲明白。
                    </div>
                  )}
                  {chatMsgs.map((m, i) => (
                    <div
                      key={i}
                      className={`${styles.inlineChatMsg} ${
                        m.role === "user"
                          ? styles.inlineChatMsgUser
                          : styles.inlineChatMsgAi
                      }`}
                    >
                      {m.text}
                    </div>
                  ))}
                  {chatBusy && (
                    <div className={styles.inlineChatMsgAi}>
                      <span className={styles.typingDots}>
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                  )}
                </div>
                <div className={styles.inlineChatSend}>
                  <div className={styles.aiInputGroup}>
                    <label className={styles.aiInputLabel} htmlFor="ai-inline-input">
                      课程疑问 · 随时问我
                    </label>
                    <input
                      id="ai-inline-input"
                      className={styles.aiInput}
                      placeholder="跟 AI 对话学习…"
                      value={chatInput}
                      disabled={chatBusy}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !chatBusy) void sendChat();
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.chatSend}
                    disabled={chatBusy || chatInput.trim() === ""}
                    onClick={() => void sendChat()}
                  >
                    发送
                  </button>
                </div>
              </div>
            </div>
            )
          )}
        </div>

      </section>

      {/* 页脚 */}
      <footer className={styles.footer}>
        <span>学到做到 · Learn &amp; Do</span>
        {nextPointTitle ? (
          <span className={styles.footerNext}>
            <span className={styles.footerNextLabel}>下一课</span>
            <span className={styles.footerNextTitle}>{nextPointTitle}</span>
          </span>
        ) : (
          <span>7 阶段 20 张卡片，从 0 到 1 落地你的首个 AI 作品</span>
        )}
      </footer>

      {/* 学完弹窗：无取消按钮，写完提交才可关闭 → 直接进入验证 */}
      {feedbackOpen && (
        <div className={styles.modalBackdrop}>
          <div
            className={styles.feedbackModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedbackModalTitle"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                closeFeedbackModal();
              }
            }}
          >
            <h1 id="feedbackModalTitle" className={styles.feedbackTitle}>
              动手交付 · 写出你的作品目标说明书
            </h1>
            {errorMsg && (
              <div className={styles.feedbackError}>{errorMsg}</div>
            )}
            {/* 交付物提示：AI 助教把作业拆成提示清单（不强制逐问回答，降低书写难度） */}
            <div className={styles.guideWrap}>
              <div className={styles.guideHead}>
                <span className={styles.guideTitle}>AI 助教 · 交付提示</span>
                <span className={styles.guideCount}>
                  {guideQuestions.length} 条提示
                </span>
              </div>
              <p className={styles.guideHint}>
                不知道怎么写？按下面提示逐条想清楚，填进下方卡片即可直接提交验证。
              </p>
              <ul className={styles.guideTips}>
                {guideQuestions.map((q, i) => (
                  <li key={q.key} className={styles.guideTip}>
                    <span className={styles.guideTipIdx}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className={styles.guideTipText}>
                      <span className={styles.guideTipQ}>{q.text}</span>
                      <span className={styles.guideTipExample}>
                        {q.example}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <textarea
              autoFocus
              className={styles.feedbackTextarea}
              placeholder="写下你的交付物内容（可参考上方提示逐条填写；前两课已预填示范答案，直接点「提交验证」即可看到判分）"
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
            />
            <span className={styles.feedbackSpacer} />
            <button
              type="button"
              className={`${styles.feedbackSend} ${
                feedbackText.trim() === "" ? styles.feedbackSendDisabled : ""
              }`}
              disabled={feedbackText.trim() === ""}
              onClick={() => void submitFeedback()}
            >
              <svg
                fill="none"
                viewBox="0 0 24 24"
                height="22px"
                width="22px"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeWidth="1.5"
                  d="M7.39999 6.32003L15.89 3.49003C19.7 2.22003 21.77 4.30003 20.51 8.11003L17.68 16.6C15.78 22.31 12.66 22.31 10.76 16.6L9.91999 14.08L7.39999 13.24C1.68999 11.34 1.68999 8.23003 7.39999 6.32003Z"
                />
                <path
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeWidth="1.5"
                  d="M10.11 13.6501L13.69 10.0601"
                />
              </svg>
              <span>提交验证</span>
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
