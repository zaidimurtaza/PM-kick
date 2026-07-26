"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { AgentChart } from "./agent-chart";
import { FileThumbnail, isImageFile } from "./file-thumbnail";
import { ToolActivity } from "./tool-activity";
import type { AgentUIMessage, ChartSpec } from "@/lib/agent/types";

/**
 * The transcript. User turns are right-aligned bubbles; assistant turns are
 * full-width and bubble-less, so tool cards, tables and charts get the whole
 * column instead of being squeezed into a speech bubble.
 */
export function ChatView({ messages, busy }: { messages: AgentUIMessage[]; busy: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const signature = messages
    .map(m => `${m.id}:${m.parts.length}:${(m.parts[m.parts.length - 1] as { text?: string } | undefined)?.text?.length ?? 0}`)
    .join("|");

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (busy) el.scrollTop = el.scrollHeight;
    else el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [signature, busy]);

  const last = messages[messages.length - 1];
  const awaitingFirstToken = busy && last?.role === "assistant" && last.parts.length === 0;
  const awaitingUserTurn = busy && last?.role === "user";

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto px-4 pb-44 pt-5 sm:px-6 sm:pt-6">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {messages.map(message => (
          message.role === "user"
            ? <UserTurn key={message.id} message={message} />
            : <AssistantTurn key={message.id} message={message} busy={busy} />
        ))}
        {(awaitingFirstToken || awaitingUserTurn) && <ThinkingIndicator />}
      </div>
    </div>
  );
}

function UserTurn({ message }: { message: AgentUIMessage }) {
  const text = message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map(p => p.text)
    .join("");
  const refs = message.metadata?.references ?? [];
  const files = message.metadata?.attachments ?? [];

  return (
    <div className="flex justify-end">
      <div className="flex max-w-[88%] flex-col items-end gap-2">
        {(refs.length > 0 || files.length > 0) && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {refs.map(r => (
              <span
                key={`${r.kind}:${r.id}`}
                className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--amber)/0.12)] px-2.5 py-1 text-[11px] font-medium text-foreground ring-1 ring-[hsl(var(--amber)/0.3)]"
              >
                <span className="text-[9px] uppercase tracking-wide text-muted-foreground">{r.kind}</span>
                {r.label}
              </span>
            ))}
            {files.map(f => (
              <span
                key={f.fileId}
                className="inline-flex items-center gap-1.5 rounded-full bg-muted py-0.5 pl-0.5 pr-2.5 text-[11px] font-medium text-foreground"
              >
                {isImageFile(f.mimeType, f.name) ? (
                  <FileThumbnail fileId={f.fileId} name={f.name} className="h-5 w-5 rounded-full" />
                ) : (
                  <span className="text-[9px] uppercase tracking-wide text-muted-foreground px-1">file</span>
                )}
                <span className="max-w-[120px] truncate">{f.name}</span>
              </span>
            ))}
          </div>
        )}
        {text && (
          <div className="agent-user-bubble whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[14px] leading-6 shadow-sm">
            {text}
          </div>
        )}
      </div>
    </div>
  );
}

function AssistantTurn({ message, busy }: { message: AgentUIMessage; busy: boolean }) {
  const [copied, setCopied] = useState(false);

  const fullText = message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map(p => p.text)
    .join("\n\n");

  const usage = message.metadata;
  const lastPart = message.parts[message.parts.length - 1] as { type?: string; state?: string } | undefined;
  const composing = busy
    && !!lastPart?.type?.startsWith("tool-")
    && lastPart.state === "output-available";

  async function copy() {
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied — nothing useful to say, the button simply won't confirm.
    }
  }

  return (
    <div className="group flex flex-col gap-2.5">
      {message.parts.map((part, i) => {
        if (part.type === "text") {
          return part.text ? <Markdown key={i}>{part.text}</Markdown> : null;
        }

        if (part.type === "tool-render_chart") {
          if (part.state === "output-available" || part.state === "input-available") {
            const spec = part.input as ChartSpec | undefined;
            return spec?.data?.length ? <AgentChart key={i} spec={spec} /> : null;
          }
          return null;
        }

        if (part.type.startsWith("tool-")) {
          const p = part as typeof part & { state: string; input?: unknown; output?: unknown; errorText?: string };
          return (
            <ToolActivity
              key={i}
              toolName={part.type.slice("tool-".length)}
              state={p.state}
              input={p.input}
              output={p.output}
              errorText={p.errorText}
            />
          );
        }

        if (part.type === "dynamic-tool") {
          return (
            <ToolActivity
              key={i}
              toolName={part.toolName}
              state={part.state}
              input={"input" in part ? part.input : undefined}
              output={"output" in part ? part.output : undefined}
              errorText={"errorText" in part ? part.errorText : undefined}
            />
          );
        }

        return null;
      })}

      {composing && <ThinkingIndicator label="Writing answer" />}

      {fullText && !busy && (
        <div className="flex items-center gap-3 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            onClick={copy}
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {copied
              ? <><Check size={12} className="text-emerald-600" /> Copied</>
              : <><Copy size={12} /> Copy</>}
          </button>
          {usage?.totalTokens != null && (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {usage.model && <span className="mr-1.5">{usage.model.split(":").pop()}</span>}
              {usage.inputTokens?.toLocaleString() ?? "?"} in · {usage.outputTokens?.toLocaleString() ?? "?"} out
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Elapsed-time spinner — a stalled model should look stalled, not idle. */
function ThinkingIndicator({ label = "Thinking" }: { label?: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="inline-flex items-center gap-2 rounded-full bg-muted/70 px-3 py-1.5 font-mono text-[12px] text-muted-foreground ring-1 ring-border/60">
      <Loader2 size={12} className="animate-spin text-[hsl(var(--amber))]" />
      <span>{label}</span>
      <span className="opacity-60">· {seconds}s</span>
    </div>
  );
}
