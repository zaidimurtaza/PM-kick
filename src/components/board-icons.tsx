import { cn } from "@/lib/utils";
import { PRIORITY_TOOLTIPS, STORY_STATUS_TOOLTIPS } from "@/lib/badge-tooltips";

/**
 * Linear-style status glyph. The in-progress state is a pie whose fill tracks
 * "partway done", which is why it's hand-rolled rather than a lucide icon.
 */
export function StatusIcon({ status, size = 14, className }: { status: string; size?: number; className?: string }) {
  const tooltip = STORY_STATUS_TOOLTIPS[status as keyof typeof STORY_STATUS_TOOLTIPS]
    ?? `Status: ${status.replace(/_/g, " ")}`;
  const common = { width: size, height: size, viewBox: "0 0 14 14", className: cn("shrink-0", className) };

  let icon: React.ReactNode;
  if (status === "done") {
    icon = (
      <svg {...common} aria-hidden>
        <circle cx="7" cy="7" r="6" className="fill-[hsl(var(--amber))]" />
        <path d="M4.2 7.2l1.9 1.9 3.7-3.9" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  } else if (status === "in_progress") {
    icon = (
      <svg {...common} aria-hidden>
        <circle cx="7" cy="7" r="5.5" fill="none" className="stroke-amber-500" strokeWidth="1.5" />
        <path d="M7 7 L7 2.5 A4.5 4.5 0 0 1 7 11.5 Z" className="fill-amber-500" />
      </svg>
    );
  } else if (status === "backlog") {
    icon = (
      <svg {...common} aria-hidden>
        <circle cx="7" cy="7" r="5.5" fill="none" className="stroke-muted-foreground/70" strokeWidth="1.5" strokeDasharray="2 2" />
      </svg>
    );
  } else {
    icon = (
      <svg {...common} aria-hidden>
        <circle cx="7" cy="7" r="5.5" fill="none" className="stroke-muted-foreground/70" strokeWidth="1.5" />
      </svg>
    );
  }

  return <span title={tooltip} className="inline-flex shrink-0">{icon}</span>;
}

export const PRIORITY_LABELS = ["No priority", "Low", "Medium", "High", "Urgent"];

/**
 * Priority glyph: ascending bars for low→high, an alert chip for urgent, and
 * three dots when unset — same vocabulary as Linear so the row scans at a glance.
 */
export function PriorityIcon({ priority, size = 14, className }: { priority: number; size?: number; className?: string }) {
  const tooltip = PRIORITY_TOOLTIPS[Math.min(Math.max(priority, 0), PRIORITY_TOOLTIPS.length - 1)]!;
  const common = { width: size, height: size, viewBox: "0 0 14 14", className: cn("shrink-0", className) };

  let icon: React.ReactNode;
  if (priority >= 4) {
    icon = (
      <svg {...common} aria-hidden>
        <rect x="1.5" y="1.5" width="11" height="11" rx="2.5" className="fill-orange-500" />
        <path d="M7 4v3.6M7 9.8v.6" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  } else if (priority <= 0) {
    icon = (
      <svg {...common} aria-hidden>
        <path d="M2.5 7h1.6M6.2 7h1.6M9.9 7h1.6" className="stroke-muted-foreground" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  } else {
    const bars = [
      { x: 2, y: 8.5, h: 3.5 },
      { x: 6, y: 6, h: 6 },
      { x: 10, y: 3.5, h: 8.5 },
    ];
    icon = (
      <svg {...common} aria-hidden>
        {bars.map((b, i) => (
          <rect
            key={i}
            x={b.x}
            y={b.y}
            width="2.5"
            height={b.h}
            rx="0.75"
            className={i < priority ? "fill-foreground" : "fill-muted-foreground/30"}
          />
        ))}
      </svg>
    );
  }

  return <span title={tooltip} className="inline-flex shrink-0">{icon}</span>;
}

/** Small bordered chip used for card metadata (points, epic, sprint…). */
export function MetaPill({ icon, children, title, className }: {
  icon?: React.ReactNode; children: React.ReactNode; title?: string; className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-6 max-w-full items-center gap-1 rounded-md border border-border px-1.5 text-[11px] text-muted-foreground",
        className,
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}
