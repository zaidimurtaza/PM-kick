import { cn } from "@/lib/utils";
import type { Label, LabelColor, TaskType } from "@/lib/types";
import { TASK_TYPE_TOOLTIPS, labelTooltip, taskKeyTooltip } from "@/lib/badge-tooltips";
import { Bug, Sparkles, Wrench, Zap, PenTool, FlaskConical } from "lucide-react";

// ---------------------------------------------------------------------------
// Label colours — one source of truth for chips across the app.
// ---------------------------------------------------------------------------
const LABEL_STYLES: Record<LabelColor, { chip: string; dot: string }> = {
  amber: { chip: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900", dot: "bg-amber-500" },
  blue: { chip: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900", dot: "bg-blue-500" },
  green: { chip: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900", dot: "bg-emerald-500" },
  red: { chip: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900", dot: "bg-red-500" },
  violet: { chip: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900", dot: "bg-violet-500" },
  cyan: { chip: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-900", dot: "bg-cyan-500" },
  pink: { chip: "bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:border-pink-900", dot: "bg-pink-500" },
  orange: { chip: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-900", dot: "bg-orange-500" },
  teal: { chip: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-900", dot: "bg-teal-500" },
  slate: { chip: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/50 dark:text-slate-300 dark:border-slate-700", dot: "bg-slate-500" },
};

export const LABEL_COLOR_OPTIONS = Object.keys(LABEL_STYLES) as LabelColor[];

/** A colour label chip. `onRemove` renders an inline × for editors. */
export function LabelChip({ label, onRemove, className }: {
  label: Pick<Label, "name" | "color">; onRemove?: () => void; className?: string;
}) {
  const style = LABEL_STYLES[label.color] ?? LABEL_STYLES.slate;
  return (
    <span title={labelTooltip(label.name)} className={cn("inline-flex h-5 max-w-full items-center gap-1 rounded-full border px-2 text-[11px] font-medium", style.chip, className)}>
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", style.dot)} />
      <span className="truncate">{label.name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="-mr-0.5 ml-0.5 rounded-full opacity-60 hover:opacity-100" aria-label={`Remove ${label.name}`}>×</button>
      )}
    </span>
  );
}

/** Just the colour swatch, for label pickers. */
export function LabelSwatch({ color, className }: { color: LabelColor; className?: string }) {
  return <span className={cn("h-2.5 w-2.5 rounded-full", (LABEL_STYLES[color] ?? LABEL_STYLES.slate).dot, className)} />;
}

// ---------------------------------------------------------------------------
// Task types — colourful icon + badge
// ---------------------------------------------------------------------------
const TYPE_META: Record<TaskType, { label: string; icon: typeof Bug; text: string; bg: string }> = {
  feature: { label: "Feature", icon: Sparkles, text: "text-violet-600 dark:text-violet-400", bg: "bg-violet-50 dark:bg-violet-950/40" },
  bug: { label: "Bug", icon: Bug, text: "text-red-600 dark:text-red-400", bg: "bg-red-50 dark:bg-red-950/40" },
  chore: { label: "Chore", icon: Wrench, text: "text-slate-500 dark:text-slate-400", bg: "bg-slate-100 dark:bg-slate-800/50" },
  spike: { label: "Spike", icon: Zap, text: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-950/40" },
  design: { label: "Design", icon: PenTool, text: "text-pink-600 dark:text-pink-400", bg: "bg-pink-50 dark:bg-pink-950/40" },
  research: { label: "Research", icon: FlaskConical, text: "text-cyan-600 dark:text-cyan-400", bg: "bg-cyan-50 dark:bg-cyan-950/40" },
};

export const TASK_TYPES = Object.keys(TYPE_META) as TaskType[];
export function taskTypeLabel(type: TaskType) { return (TYPE_META[type] ?? TYPE_META.feature).label; }

/** Colourful task-type glyph (no background) for dense card rows. */
export function TaskTypeIcon({ type, size = 14, className }: { type: TaskType; size?: number; className?: string }) {
  const meta = TYPE_META[type] ?? TYPE_META.feature;
  const Icon = meta.icon;
  return (
    <span title={TASK_TYPE_TOOLTIPS[type] ?? meta.label} className="inline-flex shrink-0">
      <Icon size={size} className={cn(meta.text, className)} aria-label={meta.label} />
    </span>
  );
}

/** Task-type badge — icon in a soft tinted square, optionally with the label. */
export function TaskTypeBadge({ type, showLabel = false, size = 14 }: { type: TaskType; showLabel?: boolean; size?: number }) {
  const meta = TYPE_META[type] ?? TYPE_META.feature;
  const Icon = meta.icon;
  if (!showLabel) {
    return (
      <span title={TASK_TYPE_TOOLTIPS[type] ?? meta.label} className={cn("inline-flex h-5 w-5 items-center justify-center rounded", meta.bg)}>
        <Icon size={size} className={meta.text} />
      </span>
    );
  }
  return (
    <span title={TASK_TYPE_TOOLTIPS[type] ?? meta.label} className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium", meta.bg, meta.text)}>
      <Icon size={size} /> {meta.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Task key — monospaced ID chip
// ---------------------------------------------------------------------------
export function TaskKeyBadge({ taskKey, className }: { taskKey: string; className?: string }) {
  if (!taskKey) return null;
  return (
    <span title={taskKeyTooltip(taskKey)} className={cn("font-mono-ui text-[11px] font-medium tracking-tight text-muted-foreground", className)}>
      {taskKey}
    </span>
  );
}

// ---------------------------------------------------------------------------
// User avatar with a stable per-user colour + an unassigned state
// ---------------------------------------------------------------------------
const AVATAR_COLORS = [
  "#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444",
  "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#84cc16",
];

/** Deterministic colour for a user id/name so avatars are recognisable. */
export function avatarColorFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
}

/**
 * User avatar. Pass a name+id to get a coloured monogram, or nothing/empty for
 * the dashed "unassigned" state.
 */
export function UserAvatar({ name, userId, size = "sm", className }: {
  name?: string | null; userId?: string | null; size?: "xs" | "sm" | "md" | "lg"; className?: string;
}) {
  const sizes = { xs: "h-5 w-5 text-[9px]", sm: "h-7 w-7 text-[10px]", md: "h-8 w-8 text-xs", lg: "h-10 w-10 text-sm" };
  if (!name) {
    return (
      <span
        title="Unassigned"
        className={cn("flex shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-muted-foreground/60", sizes[size], className)}
      >
        <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden><circle cx="7" cy="5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M2.8 12c0-2.3 1.9-3.6 4.2-3.6s4.2 1.3 4.2 3.6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
      </span>
    );
  }
  return (
    <span
      title={name}
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold text-white", sizes[size], className)}
      style={{ background: avatarColorFor(userId || name) }}
    >
      {initialsOf(name)}
    </span>
  );
}
