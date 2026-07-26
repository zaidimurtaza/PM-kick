import { NextResponse } from "next/server";
import {
  APICallError, convertToModelMessages, createUIMessageStreamResponse, isStepCount,
  LoadAPIKeyError, streamText, toUIMessageStream,
} from "ai";
import { withAuth, forbidden, badRequest, notFound, rateLimit, requireUuid, ApiError } from "@/lib/api";
import {
  appendMessage, createConversation, deriveTitle, getConversation, updateConversation,
} from "@/lib/db/agent.db.service";
import { getOrgLimitsAndUsage } from "@/lib/db/billing.db.service";
import { assertAgentAllowed } from "@/lib/billing/limits.service";
import { canAccess } from "@/lib/rbac";
import { buildAgentTools } from "@/lib/agent/tools";
import { availableModels, resolveModel } from "@/lib/agent/models";
import { enrichReferenceContext, type TurnReference } from "@/lib/agent/reference-context";
import { enrichAttachments, injectFilePartsIntoMessages, type EnrichedAttachment } from "@/lib/agent/file-enrichment";
import type { AgentUIMessage } from "@/lib/agent/types";
import type { CurrentUser } from "@/lib/types";

/**
 * The agent endpoint. POST streams a UI-message SSE response: text deltas,
 * live tool-call parts (input streaming → result), and token usage metadata.
 * Authorization happens twice: here (page access + rate limit) and inside
 * every tool (team RBAC) — the model never widens what the caller may do.
 */

/** Tool loops make several provider calls; give the stream room to finish. */
export const maxDuration = 120;

/** Requests per user per minute against metered LLM providers. */
const AGENT_RATE_LIMIT = 20;
const AGENT_RATE_WINDOW_MS = 60_000;

/** Prompt-size ceilings: history sent to the model and per-message text size. */
const MAX_HISTORY_MESSAGES = 30;
const MAX_STEPS = 12;

/** A workspace file the user attached to this turn. */
interface TurnAttachment {
  fileId: string;
  name: string;
  mimeType?: string;
  excerpt?: string;
  source?: "upload" | "existing";
}

const REF_KINDS = new Set(["task", "sprint", "epic", "project", "person", "team"]);
const MAX_REFS = 10;
const MAX_ATTACHMENTS = 3;
const MAX_EXCERPT_CHARS = 8_000;

/** Clamps a client-supplied string before it reaches the prompt. */
const clamp = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

/**
 * Normalises the linked-records side-channel. This is untrusted input — it only
 * shapes the prompt, and every tool still re-checks authorization, so a forged
 * id buys nothing beyond what the caller could already reach.
 */
function parseReferences(raw: unknown): TurnReference[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .filter(r => REF_KINDS.has(String(r.kind)))
    .slice(0, MAX_REFS)
    .map(r => ({
      kind: String(r.kind),
      id: clamp(r.id, 64),
      label: clamp(r.label, 200),
      hint: clamp(r.hint, 200) || undefined,
    }))
    .filter(r => r.id && r.label);
}

/** Normalises attached workspace files for this turn. */
function parseAttachments(raw: unknown): TurnAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
    .slice(0, MAX_ATTACHMENTS)
    .map(a => ({
      fileId: clamp(a.fileId, 64),
      name: clamp(a.name, 300),
      mimeType: clamp(a.mimeType, 120) || undefined,
      excerpt: clamp(a.excerpt, MAX_EXCERPT_CHARS) || undefined,
      source: a.source === "existing" ? "existing" as const : a.source === "upload" ? "upload" as const : undefined,
    }))
    .filter(a => a.fileId && a.name);
}

/**
 * Renders the turn's side-channel context as a prompt section. Kept out of the
 * user's message so the transcript stays readable.
 */
function turnContext(enrichedLines: string[], attachments: EnrichedAttachment[]): string {
  if (enrichedLines.length === 0 && attachments.length === 0) return "";
  const lines: string[] = ["\n\nCONTEXT ATTACHED TO THE CURRENT MESSAGE"];

  if (enrichedLines.length > 0) {
    lines.push(
      "The user explicitly linked these workspace records (via the / link menu). They are fully resolved — NEVER ask the user to identify them again:",
      ...enrichedLines,
      "When the user asks a vague question ('what can you do', 'help', 'hi') while a record is linked, answer IN THE CONTEXT of that record first (e.g. list its tasks, summarize it, or explain actions available for it). Only give a generic workspace overview if nothing is linked.",
    );
  }

  if (attachments.length > 0) {
    lines.push(
      "The user attached workspace files to this message. Their contents are inlined in the user message (text excerpts and/or native file parts for images/PDFs). Read them carefully and answer about their content.",
      ...attachments.map(a => {
        const modes = [
          a.filePart ? "visual/document" : null,
          a.textExcerpt ? "text excerpt" : null,
        ].filter(Boolean).join(" + ") || "metadata only";
        return `- ${a.name} (fileId: ${a.fileId}, ${modes})${a.note ? ` — ${a.note}` : ""}`;
      }),
      "Use attach_file_to_task to link a file to a task when the user asks — use the fileId from this list.",
    );
  }

  return lines.join("\n");
}

function systemPrompt(user: CurrentUser, enrichedLines: string[], attachments: EnrichedAttachment[]): string {
  const teams = user.teams?.map(t => `${t.name} (slug: ${t.slug}, your role: ${t.role})`).join("; ") || "none";
  return `You are Pulse, the AI copilot inside the "${user.tenantName ?? "Pulse"}" project-management workspace.

Current user: ${user.name} <${user.email}> — workspace role: ${user.role} (org role: ${user.orgRole}).
Their teams: ${teams}.
Today's date: ${new Date().toISOString().slice(0, 10)}.

You act ON BEHALF of this user through tools. Rules:
- Use tools for every question about workspace data — never answer from memory or invent records. If a tool returns { error }, explain it plainly and suggest what the user can do (e.g. ask an admin).
- Permissions are enforced server-side per team; you don't need to pre-check them, but don't retry an action that was denied.
- For destructive or hard-to-reverse actions (deleting tasks, inviting people), confirm with the user first unless they explicitly asked for exactly that action.
- Resolve references naturally: teams by name, people by name, tasks by key (ENG-142), sprints by linked id/name from CONTEXT ATTACHED. When something is ambiguous AND nothing is linked, ask rather than guess.
- Never bounce a question straight back. Look first: if the user names something you can find with a tool, find it. Ask only when a tool has actually failed to resolve it, and then ask for the one missing detail — not a menu of options.
- After a write, confirm what changed with specifics (task keys, names) so the user can verify.

CREATE COMPLETE WORK, NOT PLACEHOLDERS. A task with only a title is not useful to a team. When creating a task, fill in as much of it as the request supports, in the SAME create_task call:
- epic — pick the one the work belongs to; if several could fit, ask which.
- sprint — use "current" when the user implies the work starts now ("we need to", "this sprint", "urgent"); use "backlog" for future or unscheduled work. Say which you chose.
- checklist — turn the request's implied "done" conditions into acceptance criteria. Almost every real request has some; write 2-5 concrete, checkable items.
- owner, type, points, priority, labels, dueDate — set whatever the user stated or clearly implied. Don't invent an estimate or a due date they never mentioned.
Then use link_tasks when a dependency was described ("X is blocked by Y"), and watch_task when someone should follow along.
If a required detail is genuinely missing and cannot be inferred, ask ONE focused question rather than creating something hollow.
- Format answers with GitHub-flavored Markdown: short tables for lists, bold for key figures. Task keys like ENG-142 render as clickable chips — always mention keys.
- When the user asks for a visual, or a distribution/comparison would be clearer as a picture, call render_chart with REAL data you fetched — never fabricated numbers.
- CALENDAR: Use calendar tools for scheduling, availability, and "what meetings do I have". Never invent meeting times or attendees.
  - Call get_calendar_status before schedule_meeting; if not connected, tell the user to connect at Calendar → Connect Google (/calendar).
  - For "find a time" / "when is everyone free": get_team_availability or suggest_meeting_times, then confirm with the user before schedule_meeting.
  - For schedule_meeting: confirm title, time (with timezone if ambiguous), and attendee list unless the user gave all details explicitly.
  - list_calendar_events accepts ISO datetimes or YYYY-MM-DD. Default to my filter unless user asks for team/all view.
  - respond_to_meeting needs pulseEventId (UUID) from list results — not the google: prefixed id.
- ATTACHED FILES: When the user attaches files, their content is in the message (text and/or image/PDF parts). Analyze what they sent — summarize, extract data, answer questions about it. For images describe what you see; for PDFs/docs read the extracted text. Never claim you cannot see an attached file without checking the message content first.
  - To link an attached file to a task, call attach_file_to_task with the task key and the fileId from CONTEXT ATTACHED — no upload needed.
- Be concise. Lead with the answer, not with what you did. Never restate raw ids in the reply — the user sees what they linked.${turnContext(enrichedLines, attachments)}`;
}

/**
 * Turns a streaming failure into something the user can act on.
 *
 * Provider errors are surfaced verbatim because they are almost always a
 * configuration fault the operator must fix — a retired model id, a bad key, a
 * quota — and hiding them behind "something went wrong" sent the real cause to
 * the server log only. They describe our request, not workspace data, so this
 * leaks nothing about the tenant. Anything unrecognised stays generic.
 * @param {unknown} error - Thrown value from the stream
 * @returns {string} Message shown in the chat
 */
function clientErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (LoadAPIKeyError.isInstance(error)) {
    return "The AI provider key is missing or malformed. Check your environment variables.";
  }
  if (APICallError.isInstance(error)) {
    const detail = (error.data as { error?: { message?: string } } | undefined)?.error?.message
      ?? error.message;
    return `AI provider error (${error.statusCode ?? "no status"}): ${detail}`;
  }
  return "The agent hit an error. Please try again.";
}

/**
 * GET /api/agent — models available to the picker (based on configured keys).
 */
export async function GET() {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    return NextResponse.json({ models: availableModels() });
  });
}

/** Plain text of a message, for deriving a thread title. */
function messageText(message: AgentUIMessage | undefined): string {
  if (!message) return "";
  return message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map(p => p.text)
    .join(" ");
}

/**
 * POST /api/agent — streaming chat turn.
 * Body: { messages: AgentUIMessage[], model?: string, conversationId?: string }
 *
 * Persistence is server-side and happens after the stream ends, so a thread
 * records what the agent actually did — tool calls and all — even if the user
 * closes the tab mid-answer.
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "agent")) throw forbidden();
    rateLimit(`agent:${user.id}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS);

    const { limits, usage } = await getOrgLimitsAndUsage(user.tenantId);
    assertAgentAllowed(limits, usage);

    let body: {
      messages?: unknown; model?: unknown; conversationId?: unknown;
      references?: unknown; attachments?: unknown;
    };
    try {
      body = await request.json();
    } catch {
      throw badRequest("Request body must be valid JSON");
    }
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      throw badRequest("messages is required");
    }
    // Bound what reaches the provider: long sessions keep only the recent tail.
    const messages = (body.messages as AgentUIMessage[]).slice(-MAX_HISTORY_MESSAGES);

    const { model, info } = resolveModel(body.model);
    const tools = buildAgentTools(user);

    // Resolve the thread before streaming so a failure surfaces as a normal
    // error response rather than mid-stream.
    const lastUserMessage = [...messages].reverse().find(m => m.role === "user");
    let conversationId: string | null = null;
    if (typeof body.conversationId === "string" && body.conversationId) {
      const existing = await getConversation(requireUuid(body.conversationId, "conversationId"), user.tenantId, user.id);
      if (!existing) throw notFound("Conversation not found");
      conversationId = existing.id;
    } else {
      const created = await createConversation(
        user.tenantId, user.id, deriveTitle(messageText(lastUserMessage)), info.id,
      );
      conversationId = created.id;
    }

    const parsedAttachments = parseAttachments(body.attachments);

    if (lastUserMessage) {
      await appendMessage({
        id: lastUserMessage.id,
        conversationId,
        orgId: user.tenantId,
        role: "user",
        parts: lastUserMessage.parts,
        metadata: {
          ...lastUserMessage.metadata,
          attachments: parsedAttachments.map(a => ({
            fileId: a.fileId,
            name: a.name,
            mimeType: a.mimeType,
            source: a.source,
          })),
        },
      });
    }

    const parsedReferences = parseReferences(body.references);
    const enrichedReferenceLines = await enrichReferenceContext(user.tenantId, parsedReferences);

    const enrichedAttachments = await enrichAttachments(user, parsedAttachments);
    const supportsMultimodal = !!(info.supportsVision || info.supportsDocuments);

    const baseModelMessages = await convertToModelMessages(messages, {
      tools, ignoreIncompleteToolCalls: true,
    });
    const modelMessages = injectFilePartsIntoMessages(
      baseModelMessages, enrichedAttachments, supportsMultimodal,
    );

    const result = streamText({
      model,
      system: systemPrompt(user, enrichedReferenceLines, enrichedAttachments),
      messages: modelMessages,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      onError: ({ error }) => console.error("[agent] stream error:", error),
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream<typeof tools, AgentUIMessage>({
        stream: result.stream,
        tools,
        originalMessages: messages,
        messageMetadata: ({ part }) => {
          if (part.type === "start") return { model: info.id };
          if (part.type === "finish") {
            return {
              inputTokens: part.totalUsage.inputTokens,
              outputTokens: part.totalUsage.outputTokens,
              totalTokens: part.totalUsage.totalTokens,
            };
          }
          return undefined;
        },
        onError: clientErrorMessage,
        onEnd: async ({ responseMessage }) => {
          try {
            await appendMessage({
              id: responseMessage.id,
              conversationId,
              orgId: user.tenantId,
              role: "assistant",
              parts: responseMessage.parts,
              metadata: responseMessage.metadata,
            });
            await updateConversation(conversationId, user.tenantId, user.id, {
              model: info.id,
              addTokens: responseMessage.metadata?.totalTokens ?? 0,
            });
          } catch (e) {
            // Losing the transcript must not fail a turn the user already saw.
            console.error("[agent] failed to persist turn:", e);
          }
        },
      }),
      headers: { "x-conversation-id": conversationId },
    });
  });
}
