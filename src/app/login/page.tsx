"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input, Label } from "@/components/ui";

/**
 * Email/password sign in.
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) {
      setLoading(false);
      setError(err.message);
      return;
    }

    // Route to the correct step: incomplete onboarding -> /onboarding, else the
    // requested `next` (same-origin only) or the dashboard.
    let destination = "/dashboard";
    try {
      const me = await fetch("/api/me").then(r => r.json());
      if (me?.needsOnboarding) {
        destination = "/onboarding";
      } else {
        const raw = new URLSearchParams(window.location.search).get("next");
        if (raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) {
          destination = raw;
        }
      }
    } catch {
      /* fall back to /dashboard; app chrome will still gate onboarding */
    }

    setLoading(false);
    router.push(destination);
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-semibold">Sign in to Pulse</h1>
        <p className="mt-2 text-sm text-muted-foreground">Use your work email and password.</p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Email</span>
            <Input type="email" autoComplete="email" name="email" value={email} onChange={setEmail} placeholder="you@company.com" />
          </Label>
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Password</span>
            <Input type="password" autoComplete="current-password" name="password" value={password} onChange={setPassword} placeholder="••••••••" />
          </Label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end">
            <Link href="/forgot-password" className="text-xs font-medium text-accent hover:underline">
              Forgot password?
            </Link>
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          New here?{" "}
          <Link href="/signup" className="font-medium text-accent hover:underline">Create account</Link>
        </p>
      </div>
    </div>
  );
}
