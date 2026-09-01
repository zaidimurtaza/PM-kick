/**
 * The email catalog: every event the app can mail about, how it is delivered by
 * default, and how a stored preference blob is normalised.
 *
 * Pure module — no DB, no Next imports — so the rules are unit-testable and the
 * settings UI and the sender share one source of truth. Adding a new email is a
 * single entry here plus a renderer in ./templates.
 */
import type { NotificationType } from "@/lib/types";

/**
 * How an event reaches the inbox.
 *   instant — its own email, sent on the next outbox drain (within a minute)
 *   daily   — held and rolled into the daily digest
 *   off     — in-app only, never emailed
 */
export type DeliveryMode = "instant" | "daily" | "off";

export const DELIVERY_MODES: readonly DeliveryMode[] = ["instant", "daily", "off"] as const;

export interface EmailPreferences {
  events: Record<NotificationType, DeliveryMode>;
  /** "Your day" roundup: deferred events plus what is due and overdue. */
  dailyDigest: boolean;
  /** Monday analytics roundup: throughput, flow, health, movers. */
  weeklyDigest: boolean;
}

export interface EventMeta {
  type: NotificationType;
  label: string;
  description: string;
  group: "Work" | "Calendar";
  default: DeliveryMode;
}

/**
 * Defaults follow signal strength: things addressed to you personally arrive
 * instantly, ambient activity on things you merely watch is batched. Anything
 * noisier than that starts off, so a new workspace never feels spammy.
 */
export const EVENT_CATALOG: readonly EventMeta[] = [
  { type: "assigned", label: "Assigned to me", description: "A task is handed to you.", group: "Work", default: "instant" },
  { type: "mentioned", label: "Mentions", description: "Someone @mentions you in a comment.", group: "Work", default: "instant" },
  { type: "commented", label: "Comments on my watched work", description: "A new comment on something you watch.", group: "Work", default: "daily" },
  { type: "status_changed", label: "Status changes", description: "Watched work moves between columns.", group: "Work", default: "daily" },
  { type: "linked", label: "Links between records", description: "Watched work is linked to something else.", group: "Work", default: "off" },
  { type: "calendar_invite", label: "Meeting invitations", description: "You are added to an event.", group: "Calendar", default: "instant" },
  { type: "calendar_updated", label: "Meeting changes", description: "An event you are on is moved or edited.", group: "Calendar", default: "instant" },
  { type: "calendar_reminder", label: "Meeting reminders", description: "Shortly before an event starts.", group: "Calendar", default: "instant" },
] as const;

/** Every email this app can send, including the two scheduled digests. */
export type EmailKind = NotificationType | "daily_digest" | "weekly_digest";

export const DEFAULT_PREFERENCES: EmailPreferences = {
  events: Object.fromEntries(EVENT_CATALOG.map(e => [e.type, e.default])) as Record<NotificationType, DeliveryMode>,
  dailyDigest: true,
  weeklyDigest: true,
};

function isMode(value: unknown): value is DeliveryMode {
  return typeof value === "string" && (DELIVERY_MODES as readonly string[]).includes(value);
}

/**
 * Layers a stored (possibly partial, possibly stale) blob over the defaults.
 * Unknown keys are dropped and unknown modes fall back, so a preference row
 * written by an older release can never break sending.
 * @param {unknown} stored - Raw JSONB from notification_preferences
 * @returns {EmailPreferences} Complete, valid preferences
 */
export function normalizePreferences(stored: unknown): EmailPreferences {
  const raw = (stored ?? {}) as Partial<EmailPreferences> & { events?: Record<string, unknown> };
  const events = { ...DEFAULT_PREFERENCES.events };
  for (const meta of EVENT_CATALOG) {
    const value = raw.events?.[meta.type];
    if (isMode(value)) events[meta.type] = value;
  }
  return {
    events,
    dailyDigest: typeof raw.dailyDigest === "boolean" ? raw.dailyDigest : DEFAULT_PREFERENCES.dailyDigest,
    weeklyDigest: typeof raw.weeklyDigest === "boolean" ? raw.weeklyDigest : DEFAULT_PREFERENCES.weeklyDigest,
  };
}

/**
 * Resolves how one event should be delivered to one recipient.
 * Events deferred to "daily" are dropped when the recipient has turned the
 * daily digest off — there would be no email to roll them into.
 * @param {EmailPreferences} prefs - Recipient preferences
 * @param {NotificationType} type - Event type
 * @returns {DeliveryMode} Effective mode
 */
export function resolveMode(prefs: EmailPreferences, type: NotificationType): DeliveryMode {
  const mode = prefs.events[type] ?? "off";
  if (mode === "daily" && !prefs.dailyDigest) return "off";
  return mode;
}
