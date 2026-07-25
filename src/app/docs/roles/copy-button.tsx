"use client";

import { useState } from "react";
import { Copy, Check, Bot } from "lucide-react";

/**
 * Copies a plain-markdown version of this page to the clipboard so a user can
 * paste it into an AI agent for role clarification.
 */
export function CopyForAgent({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard unavailable (insecure context) */ }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-[hsl(var(--amber))] hover:bg-[hsl(var(--amber)/0.08)]"
      title="Copy this page as markdown to paste into an AI assistant"
    >
      {copied ? <Check size={14} className="text-emerald-500" /> : <Bot size={14} className="text-[hsl(var(--amber))]" />}
      {copied ? "Copied" : "Copy for agent"}
      {!copied && <Copy size={12} className="text-muted-foreground/60" />}
    </button>
  );
}
