import type { UIMessage } from "ai";

/**
 * Shared agent contracts imported by both the API route (server) and the chat
 * page (client). Keep this file free of server-only imports.
 */

/** Streamed onto each assistant message: model at start, usage at finish. */
export interface LinkedReference {
  kind: "task" | "sprint" | "epic" | "project" | "person" | "team";
  id: string;
  label: string;
  hint?: string;
}

export interface AgentMessageMetadata {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  /** Records linked via "/" or "@" on a user turn — shown as chips in the transcript. */
  references?: LinkedReference[];
  /** Workspace files attached to this turn. */
  attachments?: AgentAttachmentMeta[];
}

export type AgentUIMessage = UIMessage<AgentMessageMetadata>;

/** One entry in the model picker. Only models whose API key is set are offered. */
export interface AgentModelInfo {
  /** Registry id, e.g. "anthropic:claude-sonnet-5". */
  id: string;
  label: string;
  provider: "anthropic" | "google" | "groq";
  /** Can read images and PDFs natively when attached to a message. */
  supportsVision?: boolean;
  supportsDocuments?: boolean;
}

/** File attached to an agent message turn. */
export interface AgentAttachmentMeta {
  fileId: string;
  name: string;
  mimeType?: string;
  source?: "upload" | "existing";
}

/** Chart request emitted by the `render_chart` tool; drawn client-side with recharts. */
export interface ChartSpec {
  type: "bar" | "line" | "area" | "pie";
  title: string;
  /** Optional axis/series caption, e.g. "story points". */
  valueLabel?: string;
  data: { label: string; value: number }[];
}
