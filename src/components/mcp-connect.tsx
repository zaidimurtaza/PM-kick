"use client";

import { useState, useSyncExternalStore } from "react";

/** Production MCP endpoint, used for server rendering before the real origin is known. */
const DEFAULT_MCP_URL = "https://pm-kick.vercel.app/api/mcp";

const noopSubscribe = () => () => {};

/**
 * The MCP server URL for the site the visitor is on (production, preview or
 * localhost), so copied commands always point at the right deployment.
 * @returns {string} Absolute /api/mcp URL
 */
export function useMcpUrl(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => `${window.location.origin}/api/mcp`,
    () => DEFAULT_MCP_URL,
  );
}

export type McpClient = { id: string; name: string; where: string; snippet: (url: string) => string };

/** Setup for the common MCP clients. Each one runs the OAuth sign-in on first use. */
export const MCP_CLIENTS: McpClient[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    where: "Run in a terminal, then type /mcp and choose Authenticate.",
    snippet: url => `claude mcp add --transport http pulse ${url}`,
  },
  {
    id: "claude",
    name: "Claude",
    where: "Settings → Connectors → Add custom connector. Paste this URL.",
    snippet: url => url,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    where: "Settings → Apps & Connectors → Create. Paste this URL, auth: OAuth.",
    snippet: url => url,
  },
  {
    id: "cursor",
    name: "Cursor",
    where: "Add to ~/.cursor/mcp.json, then click Connect next to pulse.",
    snippet: url => JSON.stringify({ mcpServers: { pulse: { url } } }, null, 2),
  },
  {
    id: "vscode",
    name: "VS Code",
    where: "Run in a terminal, then start the server from the MCP view.",
    snippet: url => `code --add-mcp '${JSON.stringify({ name: "pulse", type: "http", url })}'`,
  },
];

/**
 * Copy-to-clipboard button with a short "Copied" confirmation.
 * @param {object} props - Text to copy, optional label and class
 */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch { /* clipboard blocked (insecure context) */ }
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}
