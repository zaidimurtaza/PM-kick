"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Input, Label, SectionTitle } from "@/components/ui";

interface MemberRate {
  id: string;
  name: string;
  email: string;
  role: string;
  team: string;
  costRate: number | null;
  billRate: number | null;
  weeklyHours: number;
}

interface RatesResponse {
  currency: string;
  defaultCostRate: number;
  defaultBillRate: number;
  members: MemberRate[];
}

interface Draft {
  costRate: string;
  billRate: string;
  weeklyHours: string;
}

/** Empty means "inherit the workspace default" — distinct from 0 (unpaid/internal). */
function toField(value: number | null): string {
  return value === null || value === undefined ? "" : String(value);
}

function draftOf(m: MemberRate): Draft {
  return { costRate: toField(m.costRate), billRate: toField(m.billRate), weeklyHours: String(m.weeklyHours) };
}

/**
 * Workspace rate defaults plus per-member overrides.
 *
 * Rates are what turn logged hours into money: with none set, every cost,
 * billed and margin figure on Financials is structurally zero. Editing a rate
 * only affects hours logged from now on — entries snapshot the rate they were
 * booked at.
 */
export function RatesPanel() {
  const [data, setData] = useState<RatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [currency, setCurrency] = useState("");
  const [defaultCostRate, setDefaultCostRate] = useState("");
  const [defaultBillRate, setDefaultBillRate] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/settings/rates")
      .then(r => { if (r.status === 403) { setHidden(true); throw new Error("forbidden"); } return r.json(); })
      .then((d: RatesResponse) => {
        setData(d);
        setCurrency(d.currency);
        setDefaultCostRate(String(d.defaultCostRate));
        setDefaultBillRate(String(d.defaultBillRate));
        setDrafts(Object.fromEntries(d.members.map(m => [m.id, draftOf(m)])));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  function flash(message: string) {
    setSaved(message);
    setError("");
    window.setTimeout(() => setSaved(""), 2500);
  }

  function saveDefaults() {
    setError("");
    fetch("/api/settings/rates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency, defaultCostRate, defaultBillRate }),
    })
      .then(r => r.json().then(b => { if (!r.ok) throw new Error(b.error || "Failed to save"); return b; }))
      .then((d: Omit<RatesResponse, "members">) => {
        setData(prev => (prev ? { ...prev, ...d } : prev));
        setCurrency(d.currency);
        setDefaultCostRate(String(d.defaultCostRate));
        setDefaultBillRate(String(d.defaultBillRate));
        flash("Workspace defaults saved");
      })
      .catch(e => setError(e.message));
  }

  function saveMember(id: string) {
    const draft = drafts[id];
    if (!draft) return;
    setSavingId(id);
    setError("");
    fetch("/api/settings/rates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: id,
        costRate: draft.costRate.trim() === "" ? null : draft.costRate,
        billRate: draft.billRate.trim() === "" ? null : draft.billRate,
        weeklyHours: draft.weeklyHours,
      }),
    })
      .then(r => r.json().then(b => { if (!r.ok) throw new Error(b.error || "Failed to save"); return b; }))
      .then((m: MemberRate) => {
        setData(prev => (prev ? { ...prev, members: prev.members.map(x => (x.id === m.id ? m : x)) } : prev));
        setDrafts(prev => ({ ...prev, [m.id]: draftOf(m) }));
        flash(`Rates saved for ${m.name}`);
      })
      .catch(e => setError(e.message))
      .finally(() => setSavingId(null));
  }

  if (hidden) return null;
  if (loading) {
    return (
      <section className="mb-8">
        <SectionTitle>Rates &amp; billing</SectionTitle>
        <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Loading rates…</div>
      </section>
    );
  }
  if (!data) return null;

  const isDirty = (m: MemberRate) => {
    const draft = drafts[m.id];
    if (!draft) return false;
    const original = draftOf(m);
    return draft.costRate !== original.costRate
      || draft.billRate !== original.billRate
      || draft.weeklyHours !== original.weeklyHours;
  };

  return (
    <section className="mb-8">
      <SectionTitle>Rates &amp; billing</SectionTitle>
      <p className="mb-3 text-xs text-muted-foreground">
        Cost is what an hour costs you; bill is what you invoice for it. Together they drive spend and margin on
        Financials. Changes apply to time logged from now on — existing entries keep the rate they were booked at.
      </p>

      {error && <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</div>}
      {saved && <div className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">{saved}</div>}

      <div className="mb-4 rounded-xl border border-border bg-card p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label>Currency</Label>
            <Input value={currency} onChange={v => setCurrency(v.toUpperCase().slice(0, 3))} placeholder="USD" />
          </div>
          <div>
            <Label>Default cost / hour</Label>
            <Input value={defaultCostRate} onChange={setDefaultCostRate} placeholder="0" />
          </div>
          <div>
            <Label>Default bill / hour</Label>
            <Input value={defaultBillRate} onChange={setDefaultBillRate} placeholder="0" />
          </div>
        </div>
        <Button className="mt-4" size="sm" onClick={saveDefaults}>Save defaults</Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Member</th>
                <th className="w-28 px-4 py-3">Cost / hr</th>
                <th className="w-28 px-4 py-3">Bill / hr</th>
                <th className="w-28 px-4 py-3">Hrs / week</th>
                <th className="w-24 px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {data.members.map(m => {
                const draft = drafts[m.id] ?? draftOf(m);
                const dirty = isDirty(m);
                return (
                  <tr key={m.id} className="border-b border-border/60">
                    <td className="px-4 py-3">
                      <div className="text-sm font-medium text-foreground">{m.name}</div>
                      <div className="text-[11px] text-muted-foreground">{m.team || m.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        value={draft.costRate}
                        onChange={v => setDrafts(prev => ({ ...prev, [m.id]: { ...draft, costRate: v } }))}
                        placeholder={String(data.defaultCostRate)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        value={draft.billRate}
                        onChange={v => setDrafts(prev => ({ ...prev, [m.id]: { ...draft, billRate: v } }))}
                        placeholder={String(data.defaultBillRate)}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        value={draft.weeklyHours}
                        onChange={v => setDrafts(prev => ({ ...prev, [m.id]: { ...draft, weeklyHours: v } }))}
                        placeholder="40"
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="secondary" disabled={!dirty || savingId === m.id} onClick={() => saveMember(m.id)}>
                        {savingId === m.id ? "Saving…" : "Save"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Leave a rate blank to inherit the workspace default. 0 is a real rate meaning unpaid or internal.
      </p>
    </section>
  );
}
