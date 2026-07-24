"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Label } from "@/components/ui";
import { useUser } from "@/components/user-context";

/**
 * Onboarding — create organization and first team.
 */
export default function OnboardingPage() {
  const router = useRouter();
  const { user, loading: userLoading, refresh } = useUser();
  const [orgName, setOrgName] = useState("");
  const [teamName, setTeamName] = useState("Engineering");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Single source of truth = user context. If it already resolves to a real
  // membership, onboarding is done — go to the dashboard.
  const alreadyOnboarded = !!user?.id && !user.needsOnboarding;
  useEffect(() => {
    if (!userLoading && alreadyOnboarded) {
      router.replace("/dashboard");
    }
  }, [userLoading, alreadyOnboarded, router]);
  const checking = userLoading || alreadyOnboarded;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName.trim(), teamName: teamName.trim() }),
    });
    setLoading(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Failed to create organization");
      return;
    }
    // Refresh the shared user context BEFORE navigating so /dashboard sees the
    // new membership immediately (prevents a redirect back to onboarding).
    refresh();
    router.push("/dashboard");
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted border-t-[hsl(var(--amber))]" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-semibold">Set up your organization</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Step 2 of 2 — name your company workspace. You&apos;ll be the Org Admin.
        </p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Organization name</span>
            <Input value={orgName} onChange={setOrgName} placeholder="Acme Inc." />
          </Label>
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">First team name</span>
            <Input value={teamName} onChange={setTeamName} placeholder="Engineering" />
          </Label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading || !orgName.trim()}>
            {loading ? "Creating…" : "Launch workspace"}
          </Button>
        </form>
      </div>
    </div>
  );
}
