"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input, Label } from "@/components/ui";
import { GoogleSignIn } from "@/components/google-sign-in";

/** Human-readable message for a `?error=` returned by the auth callback. */
const AUTH_ERRORS: Record<string, string> = {
  link: "That sign-in link was invalid or has expired. Email links can only be used once — if you re-sent the invite, use the most recent email, or ask for a new link below.",
  auth: "We couldn't complete sign-in. Please try again or request a new link.",
};

/**
 * Email/password sign in.
 */
export default function LoginPage() {
  // useSearchParams must sit under a Suspense boundary for static prerender.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const linkError = AUTH_ERRORS[searchParams.get("error") ?? ""] ?? "";
  const nextParam = searchParams.get("next");
  const forgotPasswordHref = nextParam ? `/forgot-password?next=${encodeURIComponent(nextParam)}` : "/forgot-password";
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
        {linkError && (
          <p className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            {linkError}
          </p>
        )}
        <GoogleSignIn />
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
            <Link href={forgotPasswordHref} className="text-xs font-medium text-accent hover:underline">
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
