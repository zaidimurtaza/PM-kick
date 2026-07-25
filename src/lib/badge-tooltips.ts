import type { EpicStatus, Lane, SprintStatus, StoryStatus, TaskType } from "@/lib/types";

/** Browser tooltip for task type badges. */
export const TASK_TYPE_TOOLTIPS: Record<TaskType, string> = {
  feature: "Feature — new capability or user-facing improvement",
  bug: "Bug — something broken that needs to be fixed",
  chore: "Chore — maintenance, tooling, or non-user-facing work",
  spike: "Spike — time-boxed research or investigation",
  design: "Design — UX, visual, or product design work",
  research: "Research — discovery, analysis, or exploration",
};

/** Browser tooltip for a task key chip. */
export function taskKeyTooltip(taskKey: string): string {
  return `Task ID ${taskKey} — unique identifier; click to copy`;
}

/** Browser tooltip for a colour label chip. */
export function labelTooltip(name: string): string {
  return `Label: ${name} — used to filter and group work`;
}

/** Browser tooltip for story/task workflow status icons. */
export const STORY_STATUS_TOOLTIPS: Record<StoryStatus, string> = {
  backlog: "Backlog — not yet scheduled for work",
  todo: "To do — ready to be picked up",
  in_progress: "In progress — actively being worked on",
  done: "Done — completed",
};

/** Browser tooltip for sprint lifecycle badges. */
export const SPRINT_STATUS_TOOLTIPS: Record<SprintStatus, string> = {
  planned: "Planned sprint — scheduled but not started yet",
  active: "Active sprint — team is delivering work in this time box",
  completed: "Completed sprint — time box has ended",
};

/** Browser tooltip for epic lifecycle badges. */
export const EPIC_STATUS_TOOLTIPS: Record<EpicStatus, string> = {
  planned: "Planned epic — scoped on the roadmap, not started",
  active: "Active epic — work is underway",
  done: "Done epic — all scoped work has been delivered",
};

/** Browser tooltip for roadmap lane badges. */
export const LANE_TOOLTIPS: Record<Lane, string> = {
  now: "Now — committed work, actively shaping or delivering",
  next: "Next — queued up after current priorities",
  later: "Later — deferred or exploratory initiatives",
};

/** Browser tooltip for priority levels (index matches PRIORITY_LABELS). */
export const PRIORITY_TOOLTIPS = [
  "No priority — not ranked yet",
  "Low priority — nice to have",
  "Medium priority — should be done",
  "High priority — important, do soon",
  "Urgent — needs immediate attention",
] as const;

/** Browser tooltip for project health badges. */
export const HEALTH_TOOLTIPS: Record<string, string> = {
  green: "On track — project health is good",
  amber: "At risk — needs attention soon",
  red: "Blocked — critical issues affecting delivery",
};

/** Browser tooltip for issue type badges. */
export const ISSUE_TYPE_TOOLTIPS: Record<string, string> = {
  bug: "Bug report — something is broken",
  request: "Feature request — new capability asked for",
  complaint: "Complaint — user dissatisfaction to address",
  blocker: "Blocker — preventing progress on other work",
};

/** Generic status badge tooltips used across projects, epics, sprints, issues. */
const STATUS_TOOLTIPS: Record<string, string> = {
  active: "Active — work is in progress",
  completed: "Completed — finished",
  planned: "Planned — scheduled but not started",
  done: "Done — all work delivered",
  planning: "Planning — being scoped and estimated",
  on_hold: "On hold — paused temporarily",
  open: "Open — newly reported, not triaged",
  in_progress: "In progress — being worked on",
  resolved: "Resolved — fix applied, pending verification",
  closed: "Closed — no further action needed",
  backlog: "Backlog — not yet prioritized",
  todo: "To do — ready to start",
};

/**
 * Returns a descriptive browser tooltip for a generic status string.
 * @param {string} status - Raw status key (snake_case)
 * @returns {string} Human-readable tooltip
 */
export function statusBadgeTooltip(status: string): string {
  return STATUS_TOOLTIPS[status] ?? `Status: ${status.replace(/_/g, " ")}`;
}

/** Browser tooltip for a linked task reference chip. */
export function taskRefTooltip(taskKey: string, title: string, status: string): string {
  return `${taskKey}: ${title} (${status.replace(/_/g, " ")}) — click to open`;
}

/** Browser tooltip for epic project linkage. */
export function projectLinkTooltip(name: string): string {
  return `Project: ${name} — parent initiative this epic rolls up to`;
}

/** Browser tooltip when epic budget is not yet assigned. */
export const BUDGET_PENDING_TOOLTIP = "Budget pending — no allocation approved yet";

/** Browser tooltip for stat chips on list cards. */
export function statChipTooltip(label: string, value: string | number): string {
  return `${value} ${label}`;
}
