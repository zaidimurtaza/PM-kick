"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Check, TriangleAlert, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, Label, LoadingState, SectionTitle, Select } from "@/components/ui";
import type { DeliveryMode, EmailPreferences, EventMeta } from "@/lib/email/events";

const JSON_HEADERS = { "Content-Type": "application/json" };

const MODE_LABEL: Record<DeliveryMode, string> = {
  instant: "Instant",
  daily: "Daily",
  off: "Off",
};

const MODE_HINT: Record<DeliveryMode, string> = {
  instant: "Its own email, within a minute",
  daily: "Rolled into your daily digest",
  off: "In-app only — never emailed",
};

const KIND_LABEL: Record<string, string> = {
  daily_digest: "Daily digest",
  weekly_digest: "Weekly review",
};

/**
 * A partial update. Kept separate from `Partial<EmailPreferences>` so `events`
 * can carry a single entry — intersecting with the full record would demand
 * every event on every call.
 */
interface PreferencePatch {
  events?: Partial<Record<string, DeliveryMode>>;
  dailyDigest?: boolean;
  weeklyDigest?: boolean;
}

interface PreferencesResponse {
  preferences: EmailPreferences;
  catalog: EventMeta[];
  modes: DeliveryMode[];
  sampleKinds: string[];
  configured: boolean;
}

/** Three-way segmented control for one event's delivery mode. */
function ModePicker({ value, modes, onChange }: {
  value: DeliveryMode;
  modes: DeliveryMode[];
  onChange: (mode: DeliveryMode) => void;
}) {
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-border bg-muted/40 p-0.5">
      {modes.map(mode => (
        <button
          key={mode}
          type="button"
          title={MODE_HINT[mode]}
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
          className={cn(
            "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
            value === mode
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {MODE_LABEL[mode]}
        </button>
      ))}
    </div>
  );
}

/** A labelled on/off switch for a digest. */
function DigestToggle({ title, description, checked, onChange }: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card p-4">
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--amber))]"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
      </span>
    </label>
  );
}

/**
 * Personal email settings. Every member manages their own — nothing here is
 * workspace-wide, which is why it lives outside the admin-gated Settings page.
 *
 * The event list is rendered from the catalog the API returns rather than a
 * local copy, so a new email kind appears here the moment it is added to
 * src/lib/email/events.ts.
 */
export function EmailPreferencesPanel() {
  const [data, setData] = useState<PreferencesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; message: string } | null>(null);
  const [testKind, setTestKind] = useState("assigned");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/notifications/preferences")
      .then(r => (r.ok ? r.json() : null))
      .then((body: PreferencesResponse | null) => {
        if (!active || !body) return;
        setData(body);
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  /** Applies a patch optimistically, reverting only if the server rejects it. */
  const save = useCallback((patch: PreferencePatch) => {
    setData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        preferences: {
          ...prev.preferences,
          ...patch,
          events: { ...prev.preferences.events, ...(patch.events ?? {}) },
        },
      };
    });

    fetch("/api/notifications/preferences", { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(patch) })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("Could not save"))))
      .then((body: { preferences: EmailPreferences }) => {
        setData(prev => (prev ? { ...prev, preferences: body.preferences } : prev));
        setStatus({ tone: "ok", message: "Saved" });
      })
      .catch(() => setStatus({ tone: "error", message: "Could not save — your last change was not applied" }));
  }, []);

  function sendTest() {
    setSending(true);
    setStatus(null);
    fetch("/api/notifications/preferences", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ kind: testKind }) })
      .then(r => r.json().then(body => (r.ok ? body : Promise.reject(new Error(body.error ?? "Could not send")))))
      .then((body: { to: string }) => setStatus({ tone: "ok", message: `Test sent to ${body.to}` }))
      .catch(e => setStatus({ tone: "error", message: e instanceof Error ? e.message : "Could not send" }))
      .finally(() => setSending(false));
  }

  if (loading) return <LoadingState />;
  if (!data) return null;

  const { preferences, catalog, modes, sampleKinds, configured } = data;
  const groups = [...new Set(catalog.map(e => e.group))];

  return (
    <div className="space-y-8">
      {!configured && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[hsl(var(--amber)/0.4)] bg-[hsl(var(--amber)/0.08)] p-3.5 text-sm">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[hsl(var(--amber))]" />
          <div>
            <p className="font-medium text-foreground">Email delivery is not configured</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Your choices are saved, but nothing is sent until <code className="font-mono-ui">NOTIFY_FUNCTION_URL</code> and{" "}
              <code className="font-mono-ui">NOTIFY_FUNCTION_SECRET</code> are set in the server environment.
            </p>
          </div>
        </div>
      )}

      <section>
        <SectionTitle>Digests</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          <DigestToggle
            title="Daily — your day"
            description="Weekday mornings: what's due, what's overdue, your meetings, and anything you deferred to daily."
            checked={preferences.dailyDigest}
            onChange={dailyDigest => save({ dailyDigest })}
          />
          <DigestToggle
            title="Weekly — the numbers"
            description="Monday mornings: throughput, flow, completions by team, top movers, and what's slipping."
            checked={preferences.weeklyDigest}
            onChange={weeklyDigest => save({ weeklyDigest })}
          />
        </div>
        {!preferences.dailyDigest && Object.values(preferences.events).includes("daily") && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Some events below are set to <strong>Daily</strong>. With the daily digest off they stay in-app only.
          </p>
        )}
      </section>

      <section>
        <SectionTitle>Events</SectionTitle>
        <p className="mb-3 text-xs text-muted-foreground">
          Choose how each kind of activity reaches your inbox. Everything still appears in the notifications bell either way.
        </p>
        <div className="space-y-5">
          {groups.map(group => (
            <div key={group}>
              <Label>{group}</Label>
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                {catalog.filter(e => e.group === group).map((event, i) => (
                  <div
                    key={event.type}
                    className={cn("flex items-center justify-between gap-4 px-4 py-3", i > 0 && "border-t border-border/60")}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{event.label}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{event.description}</p>
                    </div>
                    <ModePicker
                      value={preferences.events[event.type]}
                      modes={modes}
                      onChange={mode => save({ events: { [event.type]: mode } })}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle>Preview</SectionTitle>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
          <div className="min-w-52 flex-1">
            <Label>Send a sample to yourself</Label>
            <Select value={testKind} onChange={setTestKind}>
              {sampleKinds.map(kind => (
                <option key={kind} value={kind}>
                  {KIND_LABEL[kind] ?? catalog.find(e => e.type === kind)?.label ?? kind}
                </option>
              ))}
            </Select>
          </div>
          <Button size="sm" variant="secondary" disabled={sending || !configured} onClick={sendTest}>
            <span className="inline-flex items-center gap-1.5">
              <Send size={13} /> {sending ? "Sending…" : "Send test"}
            </span>
          </Button>
        </div>
      </section>

      {status && (
        <p className={cn(
          "flex items-center gap-1.5 text-xs",
          status.tone === "ok" ? "text-muted-foreground" : "text-red-600 dark:text-red-400",
        )}>
          {status.tone === "ok" ? <Check size={13} /> : <TriangleAlert size={13} />}
          {status.message}
        </p>
      )}
    </div>
  );
}

/** Entry point on the admin Settings page, linking to the personal screen. */
export function EmailPreferencesLink() {
  return (
    <section className="mb-8">
      <SectionTitle>Email notifications</SectionTitle>
      <a
        href="/settings/notifications"
        className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:bg-muted/40"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Mail size={16} className="text-muted-foreground" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">Your email preferences</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Per-person, not workspace-wide — everyone sets their own instant, daily and digest delivery.
          </span>
        </span>
      </a>
    </section>
  );
}
