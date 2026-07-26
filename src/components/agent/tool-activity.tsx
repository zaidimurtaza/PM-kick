"use client";

import { useState } from "react";
import {
  AlertTriangle, BarChart3, CalendarDays, Check, ChevronDown, Database, Loader2,
  Mail, Pencil, Plus, Search, Settings, Trash2, UserPlus,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Live rendering of one agent tool call. States come straight from the AI SDK
 * stream: input-streaming → input-available → output-available/output-error,
 * so the user watches the agent decide, fetch, and write in real time.
 */

type ToolState = "input-streaming" | "input-available" | "output-available" | "output-error" | string;

/** Verb + icon per tool. Present tense while running, past tense once done. */
const TOOL_META: Record<string, { running: string; done: string; icon: typeof Search; write?: boolean }> = {
  list_teams: { running: "Reading teams", done: "Read teams", icon: Database },
  list_members: { running: "Reading members", done: "Read members", icon: Database },
  list_projects: { running: "Reading projects", done: "Read projects", icon: Database },
  list_epics: { running: "Reading epics", done: "Read epics", icon: Database },
  list_sprints: { running: "Reading sprints", done: "Read sprints", icon: Database },
  list_tasks: { running: "Reading tasks", done: "Read tasks", icon: Database },
  get_task: { running: "Opening task", done: "Read task", icon: Search },
  my_work: { running: "Checking your work queue", done: "Read your work queue", icon: Database },
  list_issues: { running: "Reading issues", done: "Read issues", icon: Database },
  list_labels: { running: "Reading labels", done: "Read labels", icon: Database },
  list_notifications: { running: "Reading notifications", done: "Read notifications", icon: Database },
  get_capacity: { running: "Checking capacity", done: "Read capacity", icon: Database },
  financial_summary: { running: "Reading financials", done: "Read financials", icon: Database },
  get_workspace_settings: { running: "Reading workspace settings", done: "Read workspace settings", icon: Settings },
  create_team: { running: "Creating team", done: "Created team", icon: Plus, write: true },
  create_project: { running: "Creating project", done: "Created project", icon: Plus, write: true },
  update_project: { running: "Updating project", done: "Updated project", icon: Pencil, write: true },
  create_epic: { running: "Creating epic", done: "Created epic", icon: Plus, write: true },
  update_epic: { running: "Updating epic", done: "Updated epic", icon: Pencil, write: true },
  create_sprint: { running: "Creating sprint", done: "Created sprint", icon: Plus, write: true },
  update_sprint: { running: "Updating sprint", done: "Updated sprint", icon: Pencil, write: true },
  create_task: { running: "Creating task", done: "Created task", icon: Plus, write: true },
  update_task: { running: "Updating task", done: "Updated task", icon: Pencil, write: true },
  delete_task: { running: "Deleting task", done: "Deleted task", icon: Trash2, write: true },
  add_comment: { running: "Adding comment", done: "Added comment", icon: Pencil, write: true },
  create_label: { running: "Creating label", done: "Created label", icon: Plus, write: true },
  create_issue: { running: "Filing issue", done: "Filed issue", icon: Plus, write: true },
  update_issue: { running: "Updating issue", done: "Updated issue", icon: Pencil, write: true },
  add_team_member: { running: "Adding team member", done: "Added team member", icon: UserPlus, write: true },
  invite_member: { running: "Sending invitation", done: "Sent invitation", icon: Mail, write: true },
  update_workspace_settings: { running: "Updating workspace settings", done: "Updated workspace settings", icon: Settings, write: true },
  get_calendar_status: { running: "Checking calendar connection", done: "Checked calendar", icon: CalendarDays },
  list_calendar_events: { running: "Reading calendar", done: "Read calendar", icon: CalendarDays },
  get_team_availability: { running: "Checking availability", done: "Checked availability", icon: CalendarDays },
  suggest_meeting_times: { running: "Finding open slots", done: "Found open slots", icon: CalendarDays },
  schedule_meeting: { running: "Scheduling meeting", done: "Scheduled meeting", icon: CalendarDays, write: true },
  respond_to_meeting: { running: "Updating RSVP", done: "Updated RSVP", icon: CalendarDays, write: true },
  render_chart: { running: "Drawing chart", done: "Drew chart", icon: BarChart3 },
};

/** One-line summary of the arguments, so the row reads like a sentence. */
function summarize(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of ["key", "title", "name", "team", "email", "sprint", "status", "owner", "currency", "member", "type", "startsAt", "response"]) {
    const v = o[field];
    if (typeof v === "string" && v) parts.push(v);
    if (parts.length === 2) break;
  }
  return parts.join(" · ");
}

export function ToolActivity({ toolName, state, input, output, errorText }: {
  toolName: string;
  state: ToolState;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}) {
  const [open, setOpen] = useState(false);
  const meta = TOOL_META[toolName] ?? { running: toolName, done: toolName, icon: Database };
  const Icon = meta.icon;

  const running = state === "input-streaming" || state === "input-available";
  const failed = state === "output-error"
    || (!!output && typeof output === "object" && "error" in (output as object));
  const errorMessage = errorText
    ?? (failed && output && typeof output === "object" ? String((output as { error?: unknown }).error ?? "") : "");

  const label = running ? meta.running : meta.done;
  const detail = summarize(input);

  return (
    <div className={cn(
      "rounded-lg border text-xs transition-colors",
      failed
        ? "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30"
        : meta.write && !running
          ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30"
          : "border-border bg-muted/40",
    )}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left"
      >
        <span className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center rounded",
          failed
            ? "text-red-600 dark:text-red-400"
            : running
              ? "text-[hsl(var(--amber))]"
              : meta.write ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground",
        )}>
          {running
            ? <Loader2 size={13} className="animate-spin" />
            : failed ? <AlertTriangle size={13} /> : <Icon size={13} />}
        </span>
        <span className={cn("font-medium", failed ? "text-red-700 dark:text-red-300" : "text-foreground")}>
          {label}
        </span>
        {detail && <span className="truncate text-muted-foreground">{detail}</span>}
        {!running && !failed && <Check size={12} className="ml-auto shrink-0 text-emerald-600 dark:text-emerald-400" />}
        <ChevronDown size={12} className={cn("shrink-0 text-muted-foreground transition-transform", !running && !failed ? "" : "ml-auto", open && "rotate-180")} />
      </button>

      {failed && errorMessage && !open && (
        <p className="px-2.5 pb-1.5 text-[11px] text-red-700 dark:text-red-300">{errorMessage}</p>
      )}

      {open && (
        <div className="space-y-2 border-t border-border/60 px-2.5 py-2">
          <Payload label="Input" value={input} />
          {output !== undefined && <Payload label="Result" value={output} />}
          {errorText && <Payload label="Error" value={errorText} />}
        </div>
      )}
    </div>
  );
}

function Payload({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <pre className="max-h-56 overflow-auto rounded bg-background/70 p-2 font-mono text-[11px] leading-relaxed text-foreground">
        {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
