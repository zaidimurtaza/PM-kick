"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Loader2, PanelLeftClose, PanelLeftOpen, Sparkles } from "lucide-react";
import { useUser } from "@/components/user-context";
import { LoadingState, AccessDenied } from "@/components/ui";
import { ChatView } from "@/components/agent/chat-view";
import { Composer, type Attachment } from "@/components/agent/composer";
import { ConversationSidebar, type ConversationSummary } from "@/components/agent/conversation-sidebar";
import type { Mention } from "@/components/agent/mention-picker";
import { useRailCollapsed } from "@/components/agent/use-rail-state";
import { ConnectAiBanner } from "@/components/agent/connect-ai-banner";
import { canAccess } from "@/lib/rbac";
import type { AgentModelInfo, AgentUIMessage } from "@/lib/agent/types";
import type { Role } from "@/lib/types";

/**
 * Agent workspace: conversation history rail on the left, transcript and docked
 * composer on the right.
 *
 * A thread is created lazily on the first send so abandoned "New chat" clicks
 * never reach the database, and the id is obtained BEFORE streaming so the
 * server can persist the turn as it completes.
 */
export default function AgentPage() {
  const { user, loading: userLoading } = useUser();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [collapsed, setCollapsed] = useRailCollapsed();

  const [models, setModels] = useState<AgentModelInfo[] | null>(null);
  const [model, setModel] = useState("");
  const [agentTeams, setAgentTeams] = useState<{ slug: string; name: string }[]>([]);

  const { messages, sendMessage, status, stop, error, setMessages } = useChat<AgentUIMessage>({
    transport: new DefaultChatTransport({ api: "/api/agent" }),
  });

  const busy = status === "submitted" || status === "streaming";

  // Kept free of setState so effects can update state inside .then callbacks —
  // a synchronous setState in an effect body triggers a cascading render.
  const refreshConversations = useCallback(
    () => fetch("/api/agent/conversations")
      .then(r => (r.ok ? r.json() : { conversations: [] }))
      .then((d: { conversations?: ConversationSummary[] }) => d.conversations ?? [])
      .catch(() => [] as ConversationSummary[]), // Fail soft: history aids, it isn't the feature.
    [],
  );

  useEffect(() => {
    let active = true;
    refreshConversations()
      .then(rows => { if (active) setConversations(rows); })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [refreshConversations]);

  useEffect(() => {
    fetch("/api/agent")
      .then(r => (r.ok ? r.json() : { models: [] }))
      .then((d: { models?: AgentModelInfo[] }) => {
        setModels(d.models ?? []);
        if (d.models?.length) setModel(d.models[0].id);
      })
      .catch(() => setModels([]));

    fetch("/api/teams")
      .then(r => (r.ok ? r.json() : { teams: [] }))
      .then((d: { teams?: { slug: string; name: string }[] }) => {
        setAgentTeams((d.teams ?? []).map(t => ({ slug: t.slug, name: t.name })));
      })
      .catch(() => setAgentTeams([]));
  }, []);

  // Once a turn settles, pull fresh titles and token totals.
  const settled = status === "ready" && messages.length > 0;
  useEffect(() => {
    if (!settled) return;
    let active = true;
    refreshConversations().then(rows => { if (active) setConversations(rows); });
    return () => { active = false; };
  }, [settled, refreshConversations]);

  const sessionTokens = useMemo(
    () => messages.reduce((sum, m) => sum + (m.metadata?.totalTokens ?? 0), 0),
    [messages],
  );

  async function openConversation(id: string) {
    if (busy) stop();
    setConversationId(id);
    try {
      const res = await fetch(`/api/agent/conversations/${id}`);
      if (!res.ok) throw new Error("load failed");
      const data = await res.json();
      setMessages(data.messages ?? []);
      if (data.conversation?.model) setModel(data.conversation.model);
    } catch {
      setMessages([]);
    }
  }

  function newChat() {
    if (busy) stop();
    setConversationId(null);
    setMessages([]);
  }

  async function send(text: string, attachments: Attachment[] = [], references: Mention[] = []) {
    // Linked records and attachments travel beside the message, not inside it:
    // the user reads what they wrote, and the server resolves the structured
    // context into the prompt. Pasting it into the message text made the
    // transcript unreadable and put machine bookkeeping in front of a person.
    let id = conversationId;
    if (!id) {
      try {
        const res = await fetch("/api/agent/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: text, model }),
        });
        if (res.ok) {
          const data = await res.json();
          id = data.conversation.id as string;
          setConversationId(id);
          void refreshConversations();
        }
      } catch {
        // Persistence is best-effort; the turn still runs without a thread.
      }
    }

    const linked = references.map(r => ({ kind: r.kind, id: r.id, label: r.label, hint: r.hint }));

    const hasBinary = attachments.some(a =>
      /\.(pdf|png|jpe?g|gif|webp)$/i.test(a.name)
      || a.mimeType?.startsWith("image/")
      || a.mimeType === "application/pdf",
    );
    let activeModel = model;
    if (hasBinary && models?.length) {
      const current = models.find(m => m.id === model);
      if (current && !current.supportsVision) {
        const vision = models.find(m => m.supportsVision);
        if (vision) activeModel = vision.id;
      }
    }

    void sendMessage(
      {
        text: text || (attachments.length
          ? `Review the attached file${attachments.length > 1 ? "s" : ""}`
          : `About ${linked.map(r => r.label).join(", ")}`),
        metadata: {
          references: linked,
          attachments: attachments.map(a => ({
            fileId: a.fileId,
            name: a.name,
            mimeType: a.mimeType,
            source: a.source,
          })),
        },
      },
      {
        body: {
          model: activeModel,
          conversationId: id,
          references: linked,
          attachments: attachments.map(a => ({
            fileId: a.fileId,
            name: a.name,
            mimeType: a.mimeType,
            excerpt: a.excerpt,
            source: a.source,
          })),
        },
      },
    );
  }

  async function renameConversation(id: string, title: string) {
    setConversations(prev => prev.map(c => (c.id === id ? { ...c, title } : c)));
    await fetch(`/api/agent/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    }).catch(() => {});
  }

  async function removeConversation(id: string) {
    setConversations(prev => prev.filter(c => c.id !== id));
    if (id === conversationId) newChat();
    await fetch(`/api/agent/conversations/${id}`, { method: "DELETE" }).catch(() => {});
  }

  if (userLoading) return <LoadingState />;
  const role = (user?.role ?? "viewer") as Role;
  if (!user || !canAccess(role, "agent")) return <AccessDenied />;

  const noProvider = models !== null && models.length === 0;
  const firstName = user.name?.split(" ")[0] ?? "there";

  return (
    <div className="flex min-h-0 w-full flex-1">
      {!collapsed ? (
        <div className="relative hidden md:block">
          <ConversationSidebar
            conversations={conversations}
            activeId={conversationId}
            onSelect={openConversation}
            onNew={newChat}
            onRename={renameConversation}
            onDelete={removeConversation}
            loading={historyLoading}
          />
          <button
            onClick={() => setCollapsed(true)}
            aria-label="Collapse history"
            className="absolute right-2 top-3.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
      ) : (
        <div className="hidden w-12 shrink-0 flex-col items-center border-r border-border bg-[hsl(var(--card-solid))] py-3 md:flex">
          <button
            onClick={() => setCollapsed(false)}
            aria-label="Expand history"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PanelLeftOpen size={16} />
          </button>
        </div>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-[hsl(var(--card-solid))]/80 px-4 py-1.5 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-baseline gap-2 truncate">
            <h1 className="truncate text-sm font-semibold leading-tight text-foreground">
              {conversations.find(c => c.id === conversationId)?.title ?? "Agent"}
            </h1>
            <span className="hidden truncate text-[11px] leading-tight text-muted-foreground sm:inline">
              · Acts as you · {user.team || "your workspace"} · only what your role allows
            </span>
          </div>
          {sessionTokens > 0 && (
            <span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground" title="Tokens used in this conversation">
              {sessionTokens.toLocaleString()} tokens
            </span>
          )}
        </header>

        <ConnectAiBanner />

        {noProvider && (
          <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            No AI provider configured. Set <code className="font-mono">ANTHROPIC_API_KEY</code>,{" "}
            <code className="font-mono">GOOGLE_GENERATIVE_AI_API_KEY</code>, or{" "}
            <code className="font-mono">GROQ_API_KEY</code> and restart the server.
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10 sm:px-6">
            <div className="w-full max-w-[680px]">
              <div className="mb-8 flex flex-col items-center text-center">
                <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-[hsl(var(--amber)/0.12)] ring-1 ring-[hsl(var(--amber)/0.2)]">
                  <Sparkles size={24} className="text-[hsl(var(--amber))]" />
                </div>
                <h2 className="text-[26px] font-semibold tracking-tight text-foreground sm:text-[32px]">
                  What can I get done for you, {firstName}?
                </h2>
                <p className="mt-2.5 max-w-md text-[14px] leading-relaxed text-muted-foreground">
                  Ask about anything in the workspace, or give a direct instruction — the agent
                  reads and writes real records with your permissions.
                </p>
              </div>
              <Composer
                onSend={send}
                onStop={stop}
                busy={busy}
                disabled={noProvider}
                models={models ?? []}
                model={model}
                onModelChange={setModel}
                teams={agentTeams}
                compact
              />
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {getSuggestions(role).map(s => (
                  <button
                    key={s}
                    onClick={() => void send(s)}
                    disabled={noProvider}
                    className="agent-suggestion-chip rounded-full px-3.5 py-1.5 text-xs disabled:opacity-40"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="relative min-h-0 flex-1">
            <ChatView messages={messages} busy={busy} />

            <div
              aria-hidden
              className="agent-chat-fade pointer-events-none absolute inset-x-0 bottom-0 h-36"
            />

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 px-4 pb-5 sm:px-6 sm:pb-6">
              <div className="pointer-events-auto mx-auto w-full max-w-[680px]">
                {busy && (
                  <div className="mb-3 flex justify-center">
                    <button
                      onClick={stop}
                      className="inline-flex items-center gap-1.5 rounded-full bg-foreground/95 px-3.5 py-1.5 text-[11.5px] font-medium text-background shadow-lg backdrop-blur hover:opacity-90"
                    >
                      <Loader2 size={12} className="animate-spin" />
                      Stop generating
                    </button>
                  </div>
                )}
                <Composer
                  onSend={send}
                  onStop={stop}
                  busy={busy}
                  disabled={noProvider}
                  models={models ?? []}
                  model={model}
                  onModelChange={setModel}
                  teams={agentTeams}
                />
                {error && (
                  <p className="mt-2 text-center text-xs text-red-600 dark:text-red-400">
                    {error.message || "The agent hit an error. Please try again."}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function getSuggestions(role: Role): string[] {
  switch (role) {
    case "admin":
      return [
        "Change workspace currency to INR",
        "Chart tasks by status across teams",
        "Which projects are over budget?",
        "Invite someone to the workspace",
      ];
    case "pm":
      return [
        "Plan a 2-week sprint for Engineering",
        "Create an epic with three tasks under it",
        "Who is over capacity this sprint?",
        "Chart open tasks by assignee",
      ];
    case "engineer":
      return [
        "What's on my plate this sprint?",
        "Create a bug task and assign it to me",
        "Show open blockers",
        "Move my in-progress work to done",
      ];
    default:
      return [
        "What projects are active right now?",
        "Show the current sprint status",
        "Chart project health",
        "What issues were filed recently?",
      ];
  }
}
