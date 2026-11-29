"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Kanban, LineChart } from "lucide-react";
import { ChatView } from "@/components/agent/chat-view";
import { Composer } from "@/components/agent/composer";
import { AgentChart } from "@/components/agent/agent-chart";
import { BoardCard, type BoardTask } from "@/components/board-card";
import { StatusIcon } from "@/components/board-icons";
import { ReportStat } from "@/components/report-chart-card";
import type { AgentModelInfo, AgentUIMessage, ChartSpec } from "@/lib/agent/types";
import type { Label } from "@/lib/types";
import s from "./home.module.css";

/*
 * Live product preview. Every component below is the real one from the app
 * (agent transcript, tool cards, charts, composer, board cards), fed demo
 * data. The agent tab replays scripted turns through the same message/part
 * states the AI SDK streams in production, so what visitors see is exactly
 * what the product renders.
 */

type Tab = "agent" | "board" | "reports";

export function Showcase() {
  const [tab, setTab] = useState<Tab>("agent");
  return (
    <div className={s.showcase}>
      <div className={s.showTabs} role="tablist" aria-label="Product preview">
        {TABS.map(t => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={s.showTab}
            onClick={() => setTab(t.id)}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
        <span className={s.showNote}>Live preview · real components · demo data</span>
      </div>

      {/* `dark` + .app re-declare the app's own theme, so components render exactly as in-product. */}
      <div className={`dark ${s.app}`}>
        <div className={s.appBar}>
          <i /><i /><i />
          <span>pulse.app / engineering / {tab === "agent" ? "agent" : tab === "board" ? "tasks" : "reports"}</span>
        </div>
        <div className={s.appBody}>
          {tab === "agent" && <AgentDemo />}
          {tab === "board" && <BoardDemo />}
          {tab === "reports" && <ReportsDemo />}
        </div>
      </div>
    </div>
  );
}

const TABS: { id: Tab; label: string; icon: typeof Bot }[] = [
  { id: "agent", label: "Agent", icon: Bot },
  { id: "board", label: "Board", icon: Kanban },
  { id: "reports", label: "Reports", icon: LineChart },
];

/* ── Agent: scripted replay through the real transcript ──────────── */

type Step =
  | { kind: "tool"; name: string; input: Record<string, unknown>; output: unknown; ms?: number }
  | { kind: "chart"; spec: ChartSpec }
  | { kind: "text"; text: string };

interface Script {
  prompt: string;
  steps: Step[];
  usage: { inputTokens: number; outputTokens: number };
}

const MODELS: AgentModelInfo[] = [
  { id: "anthropic:claude-sonnet-5", label: "Claude Sonnet 5", provider: "anthropic", supportsVision: true, supportsDocuments: true },
];

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(id); reject(new Error("aborted")); }, { once: true });
  });

function AgentDemo() {
  const [messages, setMessages] = useState<AgentUIMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState(MODELS[0]!.id);
  const abortRef = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const autoRef = useRef(true);

  const play = useCallback(async (script: Script) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const { signal } = ctrl;
    const uid = `u-${Date.now()}`;
    const aid = `a-${Date.now()}`;
    const parts: Record<string, unknown>[] = [];
    const user = { id: uid, role: "user", parts: [{ type: "text", text: script.prompt }] } as unknown as AgentUIMessage;
    const push = (metadata?: AgentUIMessage["metadata"]) =>
      setMessages([user, { id: aid, role: "assistant", parts: parts.map(p => ({ ...p })), metadata } as unknown as AgentUIMessage]);

    try {
      setBusy(true);
      setMessages([user]);
      await wait(650, signal);
      push();
      let n = 0;
      for (const step of script.steps) {
        if (step.kind === "tool") {
          const part: Record<string, unknown> = { type: `tool-${step.name}`, toolCallId: `c${n++}`, state: "input-available", input: step.input };
          parts.push(part);
          push();
          await wait(step.ms ?? 900, signal);
          part.state = "output-available";
          part.output = step.output;
          push();
          await wait(250, signal);
        } else if (step.kind === "chart") {
          parts.push({ type: "tool-render_chart", toolCallId: `c${n++}`, state: "output-available", input: step.spec, output: { ok: true } });
          push();
          await wait(700, signal);
        } else {
          const part: Record<string, unknown> = { type: "text", text: "" };
          parts.push(part);
          const words = step.text.split(/(\s+)/);
          for (let i = 0; i < words.length; i += 3) {
            part.text = words.slice(0, i + 3).join("");
            push();
            await wait(28, signal);
          }
        }
      }
      setBusy(false);
      push({ model: model, ...script.usage, totalTokens: script.usage.inputTokens + script.usage.outputTokens });
    } catch {
      // Aborted by a newer replay.
    }
  }, [model]);

  // Autoplay through the scripts while the section is on screen and untouched.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let i = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = false;
    const loop = async () => {
      if (!visible || !autoRef.current) return;
      await play(SCRIPTS[i % SCRIPTS.length]!);
      i++;
      timer = setTimeout(loop, 4200);
    };
    const io = new IntersectionObserver(([e]) => {
      const was = visible;
      visible = !!e?.isIntersecting;
      if (visible && !was) loop();
      if (!visible) { clearTimeout(timer); abortRef.current?.abort(); }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => { io.disconnect(); clearTimeout(timer); abortRef.current?.abort(); };
  }, [play]);

  const runText = (text: string) => {
    autoRef.current = false;
    const t = text.toLowerCase();
    const match = SCRIPTS.find(sc => sc.keywords.some(k => t.includes(k)));
    void play(match ?? fallback(text));
  };

  return (
    <div ref={rootRef} className={s.agentPane}>
      <div className={s.agentScroll}>
        {messages.length > 0 && <ChatView messages={messages} busy={busy} />}
      </div>
      <div className={s.agentDock}>
        <div className="mb-3 flex flex-wrap justify-center gap-2">
          {SCRIPTS.map(sc => (
            <button
              key={sc.prompt}
              onClick={() => { autoRef.current = false; void play(sc); }}
              className="agent-suggestion-chip rounded-full px-3.5 py-1.5 text-xs"
            >
              {sc.prompt}
            </button>
          ))}
        </div>
        <Composer
          onSend={text => runText(text)}
          onStop={() => { abortRef.current?.abort(); setBusy(false); }}
          busy={busy}
          disabled={false}
          models={MODELS}
          model={model}
          onModelChange={setModel}
          teams={[]}
        />
      </div>
    </div>
  );
}

function fallback(prompt: string): Script & { keywords: string[] } {
  return {
    prompt,
    keywords: [],
    usage: { inputTokens: 1840, outputTokens: 64 },
    steps: [{
      kind: "text",
      text: "This is a **live preview running on demo data**, so I can't act on that here. Create a workspace and I'll do it on your real projects, with your permissions.",
    }],
  };
}

const SCRIPTS: (Script & { keywords: string[] })[] = [
  {
    prompt: "Plan a 2-week sprint for Engineering",
    keywords: ["sprint", "plan"],
    usage: { inputTokens: 6214, outputTokens: 412 },
    steps: [
      { kind: "tool", name: "list_sprints", input: { team: "engineering" }, output: { sprints: [{ name: "Sprint 14", status: "active", endsAt: "2026-11-28" }] } },
      { kind: "tool", name: "list_tasks", input: { team: "engineering", status: "backlog" }, output: { count: 23 } },
      { kind: "tool", name: "get_capacity", input: { team: "Engineering", sprint: "Sprint 15" }, output: { members: 5, capacityPts: 42 } },
      { kind: "tool", name: "create_sprint", input: { name: "Sprint 15", team: "Engineering" }, output: { id: "spr_15", startsAt: "2026-11-30", endsAt: "2026-12-11" }, ms: 1100 },
      { kind: "tool", name: "update_task", input: { key: "ENG-142", sprint: "Sprint 15" }, output: { ok: true }, ms: 600 },
      { kind: "tool", name: "update_task", input: { key: "ENG-151", sprint: "Sprint 15" }, output: { ok: true }, ms: 600 },
      { kind: "chart", spec: { type: "bar", title: "Sprint 15 load by engineer", valueLabel: "story points", data: [{ label: "Ava", value: 8 }, { label: "Sam", value: 11 }, { label: "Noah", value: 7 }, { label: "Mia", value: 5 }, { label: "Leo", value: 3 }] } },
      { kind: "text", text: "**Sprint 15** is set up for Engineering, Nov 30 → Dec 11.\n\n- Pulled **11 items (34 pts)** from the backlog in priority order, against 42 pts of capacity.\n- **Sam is at 112%**. I'd move `ENG-151` to Leo, who has the most room.\n- 12 backlog items stay unscheduled; none are urgent.\n\nWant me to reassign `ENG-151` and notify the team?" },
    ],
  },
  {
    prompt: "Which projects are over budget?",
    keywords: ["budget", "cost", "spend", "financ"],
    usage: { inputTokens: 4870, outputTokens: 296 },
    steps: [
      { kind: "tool", name: "list_projects", input: { status: "active" }, output: { count: 6 } },
      { kind: "tool", name: "financial_summary", input: { currency: "USD" }, output: { overBudget: 2 }, ms: 1200 },
      { kind: "chart", spec: { type: "bar", title: "Spend vs budget (% used)", valueLabel: "% of budget", data: [{ label: "Checkout v2", value: 118 }, { label: "Mobile app", value: 104 }, { label: "Data platform", value: 86 }, { label: "Billing", value: 71 }, { label: "Onboarding", value: 54 }] } },
      { kind: "text", text: "Two projects are over budget:\n\n| Project | Budget | Spent | Used |\n|---|---|---|---|\n| Checkout v2 | $120k | $141.6k | **118%** |\n| Mobile app | $80k | $83.2k | **104%** |\n\nCheckout v2's overrun is mostly unplanned contractor hours in the last two sprints." },
    ],
  },
  {
    prompt: "Chart open tasks by status",
    keywords: ["chart", "status", "open", "tasks"],
    usage: { inputTokens: 3920, outputTokens: 188 },
    steps: [
      { kind: "tool", name: "list_tasks", input: { team: "engineering", status: "open" }, output: { count: 41 } },
      { kind: "chart", spec: { type: "pie", title: "Open tasks by status", data: [{ label: "Backlog", value: 18 }, { label: "To do", value: 9 }, { label: "In progress", value: 10 }, { label: "In review", value: 4 }] } },
      { kind: "text", text: "**41 open tasks** in Engineering. 10 are in progress, which is over the team's WIP guideline of 8. Three of those haven't moved in 4+ days." },
    ],
  },
];

/* ── Board: real BoardCard in the real column layout ─────────────── */

const L = (id: string, name: string, color: Label["color"]): Label => ({ id, tenantId: "demo", name, color });
const LABELS = { api: L("l1", "api", "blue"), web: L("l2", "web", "violet"), infra: L("l3", "infra", "slate"), bug: L("l4", "customer", "red"), perf: L("l5", "perf", "orange") };

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

function task(p: Partial<BoardTask> & Pick<BoardTask, "id" | "taskKey" | "title" | "status">): BoardTask {
  return {
    type: "feature", points: 3, priority: 2, externalTicketId: "", actualHours: 0, sprintId: "s15",
    ownerId: "u1", ownerName: "Ava Chen", ownerInitials: "AC", epicId: "e1", epicTitle: "Checkout v2",
    labels: [], dueDate: null, isOwn: false, ...p,
  };
}

const BOARD: BoardTask[] = [
  task({ id: "1", taskKey: "ENG-158", title: "Rate-limit the public invoices API", status: "backlog", type: "chore", priority: 1, ownerId: "", ownerName: "", labels: [LABELS.api], epicTitle: "Billing" }),
  task({ id: "2", taskKey: "ENG-161", title: "Spike: evaluate queue for webhook retries", status: "backlog", type: "spike", points: 2, ownerName: "Leo Park", ownerId: "u5", labels: [LABELS.infra], epicTitle: "Platform" }),
  task({ id: "3", taskKey: "ENG-142", title: "Apple Pay on the checkout sheet", status: "todo", points: 5, priority: 3, ownerName: "Sam Rivera", ownerId: "u2", labels: [LABELS.web], dueDate: day(3) }),
  task({ id: "4", taskKey: "ENG-149", title: "Card form loses focus on iOS Safari", status: "todo", type: "bug", points: 2, priority: 4, ownerName: "Mia Lopez", ownerId: "u4", labels: [LABELS.bug, LABELS.web], dueDate: day(0) }),
  task({ id: "5", taskKey: "ENG-151", title: "Retry failed payment captures with backoff", status: "in_progress", points: 5, priority: 3, ownerName: "Sam Rivera", ownerId: "u2", labels: [LABELS.api], actualHours: 6, isOwn: true }),
  task({ id: "6", taskKey: "ENG-137", title: "Cut checkout bundle below 180 kB", status: "in_progress", type: "chore", points: 3, ownerName: "Noah Kim", ownerId: "u3", labels: [LABELS.perf, LABELS.web], actualHours: 4 }),
  task({ id: "7", taskKey: "ENG-133", title: "Address autocomplete for shipping", status: "done", points: 3, ownerName: "Ava Chen", labels: [LABELS.web], actualHours: 9 }),
  task({ id: "8", taskKey: "ENG-129", title: "Design review: order summary states", status: "done", type: "design", points: 1, ownerName: "Mia Lopez", ownerId: "u4", actualHours: 2 }),
];

const COLS = [
  { key: "backlog", label: "Backlog" },
  { key: "todo", label: "To do" },
  { key: "in_progress", label: "In progress" },
  { key: "done", label: "Done" },
];

/** The same column markup as the tasks page; one card advances on a loop. */
function BoardDemo() {
  const [tasks, setTasks] = useState(BOARD);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const flow = ["todo", "in_progress", "done"];
    const id = setInterval(() => {
      setTasks(prev => prev.map(t => {
        if (t.id !== "3") return t;
        const next = flow[(flow.indexOf(t.status) + 1) % flow.length]!;
        return { ...t, status: next };
      }));
    }, 2600);
    return () => clearInterval(id);
  }, []);

  return (
    // Cards link into the app; in the preview they stay put.
    <div className={s.boardPane} onClickCapture={e => { if ((e.target as HTMLElement).closest("a")) e.preventDefault(); }}>
      <div className="flex items-baseline gap-3 px-1 pb-3">
        <h3 className="text-base font-semibold text-foreground">Sprint 15</h3>
        <span className="text-xs text-muted-foreground">Engineering · Nov 30 → Dec 11 · 34 pts</span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {COLS.map(col => {
          const items = tasks.filter(t => t.status === col.key);
          return (
            <div key={col.key} className="flex min-h-[420px] w-[252px] shrink-0 flex-col rounded-lg bg-muted/30">
              <div className="flex items-center gap-2 px-3 py-2.5">
                <StatusIcon status={col.key} />
                <span className="text-sm font-medium text-foreground">{col.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
              </div>
              <ul className="flex-1 space-y-2 px-2 pb-2">
                {items.map(t => <BoardCard key={t.id} task={t} slug="engineering" sprintName="Sprint 15" />)}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Reports: real stat tiles and agent charts ───────────────────── */

const VELOCITY: ChartSpec = {
  type: "line", title: "Velocity, last 8 sprints", valueLabel: "points completed",
  data: [{ label: "S8", value: 24 }, { label: "S9", value: 27 }, { label: "S10", value: 25 }, { label: "S11", value: 31 }, { label: "S12", value: 29 }, { label: "S13", value: 33 }, { label: "S14", value: 36 }, { label: "S15", value: 34 }],
};
const BURN: ChartSpec = {
  type: "area", title: "Sprint 14 burndown", valueLabel: "points remaining",
  data: [{ label: "D1", value: 36 }, { label: "D2", value: 34 }, { label: "D3", value: 31 }, { label: "D4", value: 31 }, { label: "D5", value: 25 }, { label: "D6", value: 19 }, { label: "D7", value: 14 }, { label: "D8", value: 9 }, { label: "D9", value: 4 }, { label: "D10", value: 0 }],
};
const HEALTH: ChartSpec = {
  type: "pie", title: "Portfolio health",
  data: [{ label: "On track", value: 9 }, { label: "At risk", value: 3 }, { label: "Blocked", value: 1 }],
};
const THROUGHPUT: ChartSpec = {
  type: "bar", title: "Throughput by team (tasks closed, 30d)", valueLabel: "tasks",
  data: [{ label: "Engineering", value: 64 }, { label: "Design", value: 22 }, { label: "Data", value: 31 }, { label: "Ops", value: 18 }],
};

function ReportsDemo() {
  return (
    <div className={s.reportsPane}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <ReportStat label="Velocity" value="34 pts" hint="+6% vs 3-sprint avg" />
        <ReportStat label="Cycle time" value="3.2 days" hint="median, last 30d" />
        <ReportStat label="Completion" value="94%" hint="Sprint 14" />
        <ReportStat label="Budget used" value="71%" hint="portfolio, YTD" />
      </div>
      <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
        <AgentChart spec={VELOCITY} />
        <AgentChart spec={BURN} />
        <AgentChart spec={THROUGHPUT} />
        <AgentChart spec={HEALTH} />
      </div>
    </div>
  );
}
