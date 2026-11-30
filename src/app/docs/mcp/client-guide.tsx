"use client";

import { useState } from "react";
import { CopyButton, MCP_CLIENTS, useMcpUrl } from "@/components/mcp-connect";

const COPY_BTN = "shrink-0 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted";

/** The MCP server URL for this deployment, with a copy button. */
export function McpUrlBox() {
  const url = useMcpUrl();
  return (
    <div className="mt-3 flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
      <code className="min-w-0 flex-1 truncate font-mono text-sm">{url}</code>
      <CopyButton text={url} className={COPY_BTN} />
    </div>
  );
}

/** Tabbed per-client setup instructions. */
export function McpClientGuide() {
  const url = useMcpUrl();
  const [active, setActive] = useState(MCP_CLIENTS[0]!.id);
  const client = MCP_CLIENTS.find(c => c.id === active) ?? MCP_CLIENTS[0]!;
  const snippet = client.snippet(url);

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex overflow-x-auto border-b border-border" role="tablist" aria-label="MCP client">
        {MCP_CLIENTS.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === active}
            onClick={() => setActive(c.id)}
            className={`shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              c.id === active ? "border-[hsl(var(--amber))] text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className="p-4">
        <p className="text-sm text-muted-foreground">{client.where}</p>
        <div className="mt-3 flex items-start gap-3 rounded-lg bg-muted/60 p-3">
          <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[13px] leading-relaxed">{snippet}</pre>
          <CopyButton text={snippet} className={COPY_BTN} />
        </div>
      </div>
    </div>
  );
}
