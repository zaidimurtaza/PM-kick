"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Bot, ChevronRight } from "lucide-react";
import { useUser } from "@/components/user-context";
import { LoadingState, AccessDenied, Button, Input } from "@/components/ui";
import { PageShell } from "@/components/page-shell";
import { PAGE_META } from "@/lib/page-meta";

interface Message {
  role: "user" | "assistant";
  text: string;
  records?: { id?: string; title?: string; name?: string; externalTicketId?: string; severity?: string; status?: string; type?: string }[];
  actionResult?: string;
}

export default function AgentPage() {
  const { user, loading: userLoading } = useUser();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [hasKey, setHasKey] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  const suggestions = user ? getSuggestions(user.role) : [];

  useEffect(() => {
    scrollRef.current?.scrollTo(0, scrollRef.current?.scrollHeight);
  }, [messages, sending]);

  async function send(text?: string) {
    const msg = (text || input).trim();
    if (!msg || sending) return;
    setInput("");
    setSending(true);
    setMessages(prev => [...prev, { role: "user", text: msg }]);
    try {
      const res = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: msg }) });
      if (res.status === 403) { setForbidden(true); return; }
      const data = await res.json();
      setMessages(prev => [...prev, { role: "assistant", text: data.text || "I couldn't process that.", records: data.records, actionResult: data.actionResult }]);
      if (data.mode === "fallback" || data.noKey) setHasKey(false);
    } catch {
      setMessages(prev => [...prev, { role: "assistant", text: "Something went wrong. Please try again." }]);
    } finally {
      setSending(false);
    }
  }

  function recordHref(r: NonNullable<Message["records"]>[number]) {
    if (!r.id) return "#";
    if (r.externalTicketId) return `/stories/${r.id}`;
    if (r.type) return `/issues/${r.id}`;
    if (r.name) return `/projects/${r.id}`;
    return `/issues/${r.id}`;
  }

  if (userLoading) return <LoadingState />;
  if (forbidden) return <AccessDenied />;

  return (
    <PageShell
      meta={PAGE_META.agent}
      contentClassName="!p-0 flex-1 overflow-hidden"
      footer={
        <div className="shrink-0 border-t border-border bg-[hsl(var(--card-solid))] px-6 py-4">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <Input value={input} onChange={setInput} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); send(); } }} placeholder="Ask or command: “Show blockers” · “Who's over capacity?”" className="flex-1" disabled={sending} />
            <Button onClick={() => send()} disabled={sending || !input.trim()}>Send</Button>
          </div>
        </div>
      }
    >
      {!hasKey && (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          Running in fallback mode — add an API key for full AI responses.
        </div>
      )}
      <div ref={scrollRef} className="flex-1 overflow-auto px-6 py-6">
        {messages.length === 0 ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-xl bg-[hsl(var(--amber)/0.12)] text-[hsl(var(--amber))]">
              <Bot size={28} />
            </div>
            <h2 className="mb-2 text-xl font-semibold text-foreground">What do you need?</h2>
            <p className="mb-8 max-w-md text-center text-sm text-muted-foreground">
              Ask about project health, sprint status, blockers, or team capacity. You can also run actions like reassigning stories.
            </p>
            <div className="grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
              {suggestions.map((s, i) => (
                <button key={i} onClick={() => send(s)} className="suggestion-chip rounded-xl px-4 py-3 text-left text-sm">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-4">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`relative max-w-[85%] rounded-2xl px-4 py-3 ${m.role === "user" ? "chat-user" : "chat-assistant pl-5"}`}>
                  <p className="text-sm leading-relaxed">{m.text}</p>
                  {m.records && m.records.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">Related records — click to open</p>
                      {m.records.map((r, j) => (
                        <Link key={j} href={recordHref(r)} className="flex items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs hover:bg-muted">
                          {r.externalTicketId && <span className="font-mono text-muted-foreground">{r.externalTicketId}</span>}
                          <span className="flex-1 font-medium">{r.title || r.name}</span>
                          <ChevronRight size={14} className="text-accent" />
                        </Link>
                      ))}
                    </div>
                  )}
                  {m.actionResult && (
                    <div className={`mt-2 rounded-lg px-3 py-2 text-xs ${m.actionResult.startsWith("Error") ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"}`}>
                      {m.actionResult.startsWith("Error") ? "✗" : "✓"} {m.actionResult}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="chat-assistant relative rounded-2xl px-4 py-3 pl-5">
                  <div className="flex gap-1">
                    {[0, 150, 300].map((d, i) => (
                      <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-[hsl(var(--amber))]" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PageShell>
  );
}

function getSuggestions(role: string): string[] {
  switch (role) {
    case "pm": return ["What's blocking the Q3 launch?", "Show me who's over capacity", "Project health summary", "How many open critical issues?"];
    case "engineer": return ["What are my tasks this sprint?", "What blockers are open?", "Current sprint status", "Show my assigned issues"];
    case "gtm": return ["What customer complaints are open?", "Recent feature requests", "Which projects are active?", "Resolved issues this week"];
    case "admin": return ["Budget across all projects", "Who's over capacity?", "What's blocking launches?", "Project health summary"];
    default: return ["What can you help with?"];
  }
}
