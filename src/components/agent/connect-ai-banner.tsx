"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Plug, X } from "lucide-react";
import { CopyButton, useMcpUrl } from "@/components/mcp-connect";

const KEY = "pulse:connect-ai-banner:dismissed";
const noopSubscribe = () => () => {};

/** Reads the dismissal flag; storage can be blocked, so failures count as not dismissed. */
function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Slim strip on top of the Agent page telling people they can drive Pulse
 * from their own AI (Claude, ChatGPT, Cursor) over MCP. Dismissible per browser.
 */
export function ConnectAiBanner() {
  const url = useMcpUrl();
  // Server render: hidden, so a dismissed banner never flashes in.
  const stored = useSyncExternalStore(noopSubscribe, readDismissed, () => true);
  const [closed, setClosed] = useState(false);
  if (stored || closed) return null;

  function dismiss() {
    setClosed(true);
    try {
      window.localStorage.setItem(KEY, "1");
    } catch { /* storage blocked: hide for this visit only */ }
  }

  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-border/70 bg-[hsl(var(--amber)/0.06)] px-4 py-2 text-sm sm:px-6">
      <Plug size={15} className="shrink-0 text-[hsl(var(--amber))]" />
      <p className="min-w-0 flex-1 truncate text-muted-foreground">
        <span className="font-medium text-foreground">Using another AI?</span>{" "}
        Connect Claude, ChatGPT or Cursor to Pulse. It works with your role&apos;s access.
      </p>
      <CopyButton
        text={url}
        label="Copy MCP URL"
        className="hidden shrink-0 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted sm:inline-block"
      />
      <Link href="/docs/mcp" className="shrink-0 text-xs font-medium text-accent hover:underline">
        Setup guide →
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X size={14} />
      </button>
    </div>
  );
}
