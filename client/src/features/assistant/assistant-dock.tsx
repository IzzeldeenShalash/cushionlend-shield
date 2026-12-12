import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ListChecks,
  Maximize2,
  MessageCircle,
  Mic,
  Minimize2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useLanguage, useT } from "../../i18n/context";
import { apiGet, apiPost } from "../../lib/api";
import { cn } from "../../lib/cn";
import {
  type AssistantStatus,
  MAX_QUESTION,
  PREF_KEY,
  reasonText,
} from "../risk/assistant/model";
import type { AgentAction } from "./agent";
import { Mascot } from "./mascot";
import { OPEN_ASSISTANT_EVENT, type OpenAssistantDetail } from "./open";
import { AgentTask, type TaskRecord, taskTitle } from "./tasks";
import { useDraggableDock } from "./use-draggable-dock";
import { useVoiceInput } from "./use-voice";
import { VOICE_PRIVACY } from "./voice";

type GuideAnswer = {
  source: "model" | "rules" | "refusal";
  label: string;
  answer: string;
  cited: { id: string; label: string; text: string }[];
  route: { id: string; path: string; label: string } | null;
  actions: AgentAction[];
  followUps: string[];
  /** Documentation sections the answer draws on; `path` opens the Docs page. */
  sources?: DocSource[];
  supported: boolean;
  fallbackReason: string | null;
  elapsedMs: number;
  disclaimer: string;
};

type DocSource = {
  id: string;
  doc: string;
  title: string;
  section: string;
  anchor: string | null;
  path: string;
  excerpt: string;
};

/** Only Docs page links are opened from a cited source. */
const docsLink = (path: string) =>
  /^\/docs\?doc=[a-z0-9_%.-]+(#[a-z0-9-]+)?$/i.test(path) ? path : null;

function Sources({ sources }: { sources: DocSource[] }) {
  const tr = useT();
  const links = sources.flatMap((s) => {
    const to = docsLink(s.path);
    return to ? [{ ...s, to }] : [];
  });
  if (!links.length) return null;
  return (
    <div className="mt-[9px]" data-testid="assistant-sources">
      <p className="flex items-center gap-[5px] text-[12.5px] font-semibold text-[color:var(--tc-5a464e)]">
        <BookOpen aria-hidden className="size-[13px]" />
        {tr("assistant.fromDocs")}
      </p>
      <ul className="mt-[5px] flex flex-col gap-[5px]">
        {links.map((s) => (
          <li key={s.id}>
            <Link
              to={s.to}
              title={s.excerpt}
              data-source={s.id}
              className="flex flex-col rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[6px] text-[13px] hover:bg-white"
            >
              <span className="font-semibold text-[color:var(--tc-a3112e)]">
                {s.title} › {s.section}
              </span>
              <span className="line-clamp-2 text-[12px] text-[color:var(--tc-3a2a31)]">
                {s.excerpt}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

type AssistantMessage = {
  id: number;
  who: "assistant";
  question: string;
  answer: GuideAnswer;
  tasks: TaskRecord[];
};
type Message =
  | { id: number; who: "user"; text: string }
  | AssistantMessage
  | { id: number; who: "error"; text: string; question: string };

/** The guide's screen id for a path (context for the assistant). */
export function pageOf(path: string): string | null {
  if (path === "/app" || path === "/app/") return "dashboard";
  const table: [string, string][] = [
    ["/app/market/new", "lend"],
    ["/app/market", "borrow"],
    ["/app/borrow", "borrow"],
    ["/app/portfolio", "portfolio"],
    ["/app/activity", "activity"],
    ["/app/notifications", "notifications"],
    ["/app/protection", "protection"],
    ["/app/positions", "secondary"],
    ["/app/risk", "risk"],
    ["/app/explorer", "explorer"],
    ["/app/xray", "xray"],
    ["/app/security", "security"],
    ["/app/analytics", "analytics"],
    ["/app/contracts", "contracts"],
    ["/app/status", "status"],
    ["/app/settings", "settings"],
    ["/docs", "docs"],
  ];
  return table.find(([p]) => path.startsWith(p))?.[1] ?? null;
}

const STARTERS = [
  "Find me the cheapest offer",
  "Show my profile and how to improve it",
  "Is everything working?",
  "Make the app purple",
  "Lend 500 tUSDM with 25 interest for 14 days",
  "Which of my loans mature this week?",
  "How does refinancing work in the spec?",
  "What can you do?",
];

function readPref() {
  try {
    return window.localStorage.getItem(PREF_KEY) !== "false";
  } catch {
    return true;
  }
}

const SOURCE_TONE: Record<GuideAnswer["source"], string> = {
  model: "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-a3112e)]",
  rules: "bg-[#efe6ea] text-[#5a464e]",
  refusal: "bg-[#fdebc9] text-[#8a5200]",
};

const chip =
  "rounded-full border border-[color:var(--tc-f3b8c5)] bg-white/70 text-left font-medium text-[color:var(--tc-a3112e)] hover:bg-white";

function Answer({
  message,
  onAsk,
  last,
}: {
  message: AssistantMessage;
  onAsk: (q: string) => void;
  last: boolean;
}) {
  const { answer, tasks } = message;
  return (
    <div className="flex max-w-[94%] flex-col gap-[8px] self-start">
      <div className="assistant-bubble rounded-[18px] rounded-tl-[6px] bg-white/85 px-[14px] py-[11px] shadow-[0_4px_14px_rgb(60_20_40/0.08)]">
        <span
          className={cn(
            "inline-flex items-center gap-[5px] rounded-full px-[9px] py-[2px] text-[12px] font-semibold",
            SOURCE_TONE[answer.source],
          )}
        >
          {answer.source === "refusal" ? (
            <ShieldAlert aria-hidden className="size-[13px]" />
          ) : (
            <Sparkles aria-hidden className="size-[13px]" />
          )}
          {answer.label}
        </span>
        <p className="mt-[7px] text-[14.5px] leading-[21px] whitespace-pre-line text-[color:var(--tc-2a0d14)]">
          {answer.answer}
        </p>
        {answer.fallbackReason && answer.source === "rules" ? (
          <p className="mt-[6px] text-[12.5px] text-[color:var(--tc-5a464e)]">
            Answered by the guide because {reasonText(answer.fallbackReason)}.
          </p>
        ) : null}
        {answer.route && tasks.length === 0 ? (
          <Link
            to={answer.route.path}
            className="dash-accent mt-[10px] inline-flex h-[34px] items-center gap-[7px] rounded-full px-[14px] text-[13.5px] font-semibold text-white"
          >
            Open {answer.route.label}
            <ArrowRight aria-hidden className="size-[15px]" />
          </Link>
        ) : null}
        {answer.cited.length ? (
          <details className="mt-[9px] text-[13px] text-[color:var(--tc-3a2a31)]">
            <summary className="cursor-pointer font-medium text-[color:var(--tc-5a464e)]">
              Based on {answer.cited.length} fact
              {answer.cited.length === 1 ? "" : "s"}
            </summary>
            <ul className="mt-[6px] flex flex-col gap-[6px]">
              {answer.cited.map((f) => (
                <li
                  key={f.id}
                  className="rounded-[10px] bg-[color:var(--tc-f7eef2)] px-[9px] py-[6px]"
                >
                  <span className="font-semibold">{f.label}.</span> {f.text}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {answer.sources?.length ? <Sources sources={answer.sources} /> : null}
      </div>
      {tasks.map((t) => (
        <AgentTask key={t.id} task={t} />
      ))}
      {last && answer.followUps?.length ? (
        <div className="flex flex-wrap gap-[6px]">
          {answer.followUps.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onAsk(q)}
              className={cn(chip, "px-[11px] py-[4px] text-[12.5px]")}
            >
              {q}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The Shield Assistant: an agent on every app screen. It talks with the
 * user, answers from the app's guide and live figures through the local
 * model (or the labelled rule-based guide), and carries out interface
 * actions as visible tasks: open screens, search, recolour the app, run
 * checks, show the user's own data (filled in this browser, never sent to
 * the model), rank offers by a stated rule and fill in the Lend form. It
 * never signs or moves funds.
 */
export function AssistantDock() {
  const tr = useT();
  const { shown } = useLanguage();
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [tab, setTab] = useState<"chat" | "tasks">("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [useModel, setUseModel] = useState(readPref);
  const { pathname } = useLocation();
  const page = pageOf(pathname);
  const titleId = useId();
  const panelId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dock = useDraggableDock();
  const list = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  const status = useQuery({
    queryKey: ["assistant-status"],
    queryFn: ({ signal }) =>
      apiGet<AssistantStatus>("/api/v1/assistant/status", signal),
    staleTime: 60_000,
    retry: false,
    enabled: open,
  });
  const history = messages.flatMap((m) =>
    m.who === "assistant" && m.answer.source !== "refusal"
      ? [{ question: m.question, answer: m.answer.answer.slice(0, 1200) }]
      : [],
  );
  const ask = useMutation({
    mutationFn: (question: string) =>
      apiPost<GuideAnswer>("/api/v1/assistant/ask", {
        question,
        page,
        useModel,
        history: history.slice(-4),
      }),
    onSuccess: (answer, question) => {
      const id = nextId.current++;
      setMessages((m) => [
        ...m,
        {
          id,
          who: "assistant",
          question,
          answer,
          tasks: (answer.actions ?? []).map((action, i) => ({
            id: `${id}-${i}-${Date.now()}`,
            action,
            at: Date.now(),
          })),
        },
      ]);
    },
    onError: (error, question) =>
      setMessages((m) => [
        ...m,
        {
          id: nextId.current++,
          who: "error",
          text: error instanceof Error ? error.message : "No answer.",
          question,
        },
      ]),
  });

  const voice = useVoiceInput({ max: MAX_QUESTION, onText: setDraft });

  useEffect(() => {
    if (open && tab === "chat") input.current?.focus();
  }, [open, tab]);
  // Opened from elsewhere (command palette, "Explain my loan"): the question
  // is only filled in, for the user to review and send.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const question = (event as CustomEvent<OpenAssistantDetail>).detail
        ?.question;
      if (question) setDraft(question.slice(0, MAX_QUESTION));
      setTab("chat");
      setOpen(true);
      requestAnimationFrame(() => {
        const box = input.current;
        if (!box) return;
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      });
    };
    window.addEventListener(OPEN_ASSISTANT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, onOpen);
  }, []);
  // Newest message in view.
  const count = messages.length + (ask.isPending ? 1 : 0);
  useEffect(() => {
    if (count) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count]);

  const send = (text: string) => {
    const question = text.trim();
    if (question.length < 3 || ask.isPending) return;
    // Late words must not refill the box after sending.
    voice.abort();
    setTab("chat");
    setMessages((m) => [
      ...m,
      { id: nextId.current++, who: "user", text: question },
    ]);
    setDraft("");
    ask.mutate(question);
  };
  const close = () => {
    voice.abort();
    setOpen(false);
    button.current?.focus();
  };
  const s = status.data;
  const live = s?.available && useModel;
  const tasks = messages.flatMap((m) => (m.who === "assistant" ? m.tasks : []));
  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.who === "assistant")?.id;

  // The panel opens on the button's side, at its height, kept on screen.
  const panelHeight =
    typeof window === "undefined"
      ? 660
      : Math.min(660, window.innerHeight - 120);
  const panelBottom =
    typeof window === "undefined"
      ? 88
      : Math.max(
          12,
          Math.min(
            dock.spot.bottom + 72,
            window.innerHeight - panelHeight - 12,
          ),
        );
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? tr("assistant.closeFab") : tr("assistant.openFab")}
        aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
        title={tr("assistant.fabTitle")}
        onClick={() => {
          if (dock.consumeDrag()) return;
          if (open) close();
          else setOpen(true);
        }}
        {...dock.handlers}
        data-testid="assistant-open"
        data-side={dock.spot.side}
        data-dragging={dock.dragging || undefined}
        style={dock.style}
        className="assistant-fab fixed z-40 grid size-[64px] touch-none place-items-center rounded-full select-none"
      >
        <span
          key={dock.landed}
          className={cn(
            "grid place-items-center",
            dock.landed > 0 && !dock.dragging && "assistant-land",
          )}
        >
          <Mascot
            className="size-[60px]"
            mood={
              ask.isPending
                ? "thinking"
                : open || dock.dragging
                  ? "listening"
                  : "idle"
            }
          />
        </span>
      </button>
      {dock.hint && !open ? (
        <p
          role="status"
          className="assistant-hint fixed z-40 rounded-full bg-white/90 px-[12px] py-[6px] text-[13px] font-semibold text-[color:var(--tc-2a0d14)] shadow-[var(--shadow-lift)]"
          style={
            dock.spot.side === "left"
              ? { left: 92, bottom: dock.spot.bottom + 18 }
              : { right: 92, bottom: dock.spot.bottom + 18 }
          }
        >
          {tr("assistant.drag")}
        </p>
      ) : null}
      {open ? (
        <section
          id={panelId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          data-testid="assistant-panel"
          data-wide={wide}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
          }}
          style={
            dock.spot.side === "left"
              ? { left: 12, bottom: wide ? 88 : panelBottom }
              : { right: 12, bottom: wide ? 88 : panelBottom }
          }
          className={cn(
            "assistant-panel dash-glass fixed z-40 flex flex-col rounded-[24px] sm:mx-[8px]",
            wide
              ? "top-[20px] w-[min(560px,calc(100vw-24px))]"
              : "h-[min(660px,calc(100dvh-120px))] w-[min(430px,calc(100vw-24px))]",
          )}
        >
          <header className="relative z-[2] border-b border-white/60 px-[18px] pt-[14px] pb-[10px]">
            <div className="flex items-start gap-[11px]">
              <Mascot
                className="size-[44px] shrink-0"
                mood={ask.isPending ? "thinking" : "listening"}
              />
              <div className="min-w-0 flex-1">
                <h2
                  id={titleId}
                  className="text-[17px] leading-[22px] font-bold text-[color:var(--tc-1e0a10)]"
                >
                  {tr("assistant.title")}
                </h2>
                <p
                  className="mt-[2px] flex items-center gap-[6px] text-[12.5px] text-[color:var(--tc-5a464e)]"
                  data-testid="dock-status"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-[8px] shrink-0 rounded-full",
                      live
                        ? "live-dot bg-[#1f9d45] text-[#1f9d45]"
                        : "bg-[#b9a5ad]",
                    )}
                  />
                  {status.isPending
                    ? tr("assistant.checking")
                    : live
                      ? tr("assistant.live", {
                          model: String(s?.installed?.name ?? s?.model),
                        })
                      : s?.available
                        ? tr("assistant.guideOff")
                        : tr("assistant.guideUnavailable")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWide((w) => !w)}
                aria-label={
                  wide ? tr("assistant.smaller") : tr("assistant.expand")
                }
                className="grid size-[34px] shrink-0 place-items-center rounded-full text-[color:var(--tc-2a0d14)] hover:bg-white/70 max-sm:hidden"
              >
                {wide ? (
                  <Minimize2 aria-hidden className="size-[16px]" />
                ) : (
                  <Maximize2 aria-hidden className="size-[16px]" />
                )}
              </button>
              <button
                type="button"
                onClick={close}
                aria-label={tr("assistant.close")}
                className="grid size-[34px] shrink-0 place-items-center rounded-full text-[color:var(--tc-2a0d14)] hover:bg-white/70"
              >
                <X aria-hidden className="size-[18px]" />
              </button>
            </div>
            <div className="mt-[10px] flex gap-[6px]">
              {(
                [
                  ["chat", tr("assistant.chat"), MessageCircle],
                  [
                    "tasks",
                    tasks.length
                      ? tr("assistant.tasksCount", { count: tasks.length })
                      : tr("assistant.tasks"),
                    ListChecks,
                  ],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                  className={cn(
                    "inline-flex h-[30px] items-center gap-[6px] rounded-full px-[12px] text-[13px] font-semibold",
                    tab === id
                      ? "dash-accent text-white"
                      : "bg-white/60 text-[color:var(--tc-5a464e)] hover:bg-white",
                  )}
                >
                  <Icon aria-hidden className="size-[14px]" />
                  {label}
                </button>
              ))}
              {messages.length ? (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  className="ms-auto inline-flex h-[30px] items-center gap-[5px] rounded-full px-[10px] text-[12.5px] font-medium text-[color:var(--tc-5a464e)] hover:bg-white/70"
                >
                  <RotateCcw aria-hidden className="size-[13px]" />{" "}
                  {tr("assistant.newChat")}
                </button>
              ) : null}
            </div>
          </header>

          <div
            ref={list}
            className="relative z-[2] flex min-h-0 flex-1 flex-col gap-[12px] overflow-y-auto px-[16px] py-[14px]"
            aria-live="polite"
          >
            {tab === "tasks" ? (
              tasks.length === 0 ? (
                <p className="text-[14px] text-[color:var(--tc-5a464e)]">
                  {tr("assistant.tasksEmpty")}
                </p>
              ) : (
                <ol
                  className="flex flex-col gap-[8px]"
                  aria-label={tr("assistant.tasks")}
                >
                  {[...tasks].reverse().map((t) => (
                    <li key={t.id} className="flex flex-col gap-[3px]">
                      <span className="text-[11.5px] text-[color:var(--tc-5a464e)]">
                        {new Date(t.at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {" · "}
                        {taskTitle(t.action)}
                      </span>
                      <AgentTask task={t} />
                    </li>
                  ))}
                </ol>
              )
            ) : (
              <>
                {messages.length === 0 ? (
                  <div className="assistant-bubble flex flex-col gap-[10px]">
                    <p className="max-w-[94%] rounded-[18px] rounded-tl-[6px] bg-white/85 px-[14px] py-[11px] text-[14.5px] leading-[21px] text-[color:var(--tc-2a0d14)]">
                      {tr("assistant.hello")}
                    </p>
                    {shown === "en" ? null : (
                      <p
                        className="max-w-[94%] text-[12.5px] text-[color:var(--tc-5a464e)]"
                        data-testid="assistant-english-note"
                      >
                        {tr("assistant.englishOnly")}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-[7px]">
                      {STARTERS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => send(q)}
                          className={cn(chip, "px-[12px] py-[5px] text-[13px]")}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {messages.map((m) =>
                  m.who === "user" ? (
                    <p
                      key={m.id}
                      className="assistant-bubble dash-accent max-w-[85%] self-end rounded-[18px] rounded-tr-[6px] px-[14px] py-[9px] text-[14.5px] leading-[21px] text-white"
                    >
                      {m.text}
                    </p>
                  ) : m.who === "assistant" ? (
                    <div
                      key={m.id}
                      data-testid="assistant-message"
                      className="flex flex-col"
                    >
                      <Answer
                        message={m}
                        onAsk={send}
                        last={m.id === lastAssistant && !ask.isPending}
                      />
                    </div>
                  ) : (
                    <div
                      key={m.id}
                      role="alert"
                      className="max-w-[92%] self-start rounded-[16px] bg-[#fde8ec] px-[14px] py-[10px] text-[14px] text-[#8a0f2a]"
                    >
                      {tr("assistant.failed", { error: m.text })}{" "}
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => send(m.question)}
                      >
                        {tr("assistant.retry")}
                      </button>
                    </div>
                  ),
                )}
                {ask.isPending ? (
                  <div
                    className="flex items-center gap-[8px] self-start rounded-[18px] rounded-tl-[6px] bg-white/85 px-[14px] py-[12px]"
                    role="status"
                  >
                    <span className="sr-only">{tr("assistant.thinking")}</span>
                    <span
                      className="flex items-center gap-[5px]"
                      aria-hidden="true"
                    >
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[12.5px] text-[color:var(--tc-5a464e)]"
                    >
                      {live
                        ? tr("assistant.thinkingLocal")
                        : tr("assistant.working")}
                    </span>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <form
            className="relative z-[2] border-t border-white/60 px-[14px] pt-[10px] pb-[12px]"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            {voice.listening ? (
              <p
                className="mb-[8px] flex items-center gap-[8px] rounded-[14px] bg-[color:var(--tc-fde8ec)] px-[12px] py-[6px] text-[12.5px] leading-[17px] text-[color:var(--tc-a3112e)]"
                data-testid="voice-listening"
              >
                <span
                  aria-hidden="true"
                  className="live-dot size-[8px] shrink-0 rounded-full bg-[color:var(--tc-c4142f)] text-[color:var(--tc-c4142f)]"
                />
                <span>
                  <strong className="font-semibold">Listening…</strong> speak
                  your question, then review it and press Send. Your browser's
                  speech service hears it, not this site.
                </span>
              </p>
            ) : null}
            {voice.error && !voice.listening ? (
              <p
                className="mb-[8px] rounded-[14px] bg-[#fdebc9] px-[12px] py-[6px] text-[12.5px] leading-[17px] text-[#7a4700]"
                data-testid="voice-error"
              >
                {voice.error}
              </p>
            ) : null}
            <p role="status" className="sr-only" data-testid="voice-status">
              {voice.announce}
            </p>
            <div className="flex items-end gap-[8px] rounded-[18px] bg-white/85 py-[6px] pe-[6px] ps-[14px] shadow-[inset_0_0_0_1px_rgb(160_60_90/0.12)]">
              <label className="sr-only" htmlFor={`${panelId}-q`}>
                {tr("assistant.ask")}
              </label>
              <textarea
                id={`${panelId}-q`}
                ref={input}
                rows={1}
                value={draft}
                maxLength={MAX_QUESTION}
                placeholder={tr("assistant.placeholder")}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
                className="max-h-[96px] min-h-[36px] flex-1 resize-none bg-transparent py-[7px] text-[14.5px] text-[color:var(--tc-2a0d14)] outline-none placeholder:text-[color:var(--tc-6a5560)]"
              />
              {voice.supported ? (
                <button
                  type="button"
                  onClick={() => {
                    if (voice.listening) voice.stop();
                    else voice.start(draft);
                  }}
                  aria-label={
                    voice.listening ? "Stop listening" : "Speak your question"
                  }
                  title={voice.listening ? "Stop listening" : VOICE_PRIVACY}
                  data-testid="voice-button"
                  data-listening={voice.listening || undefined}
                  className={cn(
                    "grid size-[36px] shrink-0 place-items-center rounded-full",
                    voice.listening
                      ? "bg-[color:var(--tc-c4142f)] text-white shadow-[0_0_0_4px_color-mix(in_oklab,var(--tc-c4142f)_22%,transparent)]"
                      : "text-[color:var(--tc-a3112e)] hover:bg-[color:var(--tc-fde8ec)]",
                  )}
                >
                  {voice.listening ? (
                    <Square
                      aria-hidden
                      className="size-[14px]"
                      fill="currentColor"
                    />
                  ) : (
                    <Mic aria-hidden className="size-[18px]" />
                  )}
                </button>
              ) : null}
              <button
                type="submit"
                aria-label={tr("assistant.send")}
                disabled={draft.trim().length < 3 || ask.isPending}
                className="dash-accent grid size-[36px] shrink-0 place-items-center rounded-full text-white disabled:opacity-45"
              >
                <ArrowUp aria-hidden className="size-[18px]" />
              </button>
            </div>
            <div className="mt-[8px] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[color:var(--tc-5a464e)]">
              <label className="inline-flex items-center gap-[6px]">
                <input
                  type="checkbox"
                  checked={useModel}
                  onChange={(e) => {
                    setUseModel(e.target.checked);
                    // Saved only when the user changes it.
                    try {
                      window.localStorage.setItem(
                        PREF_KEY,
                        String(e.target.checked),
                      );
                    } catch {
                      // Preferences are optional.
                    }
                  }}
                  className="size-[14px] accent-[color:var(--tc-c4142f)]"
                  data-testid="assistant-use-model-dock"
                />
                {tr("assistant.useModel")}
              </label>
              <span>{tr("assistant.youSign")}</span>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
