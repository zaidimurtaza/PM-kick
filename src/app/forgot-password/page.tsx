"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input } from "@/components/ui";

/**
 * Requests a password-reset email via Supabase. The emailed link routes through
 * /auth/callback (recovery session) to /set-password, which then forwards to
 * whatever page sent the user here (e.g. back to an invite-accept page).
 */
export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordForm />
    </Suspense>
  );
}

function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();
    const rawNext = searchParams.get("next");
    const finalNext = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/\\")
      ? rawNext
      : "/dashboard";
    const setPasswordUrl = `/set-password?next=${encodeURIComponent(finalNext)}`;
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(setPasswordUrl)}`;
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    // Always report success (don't reveal whether an account exists).
    setSent(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        {sent ? (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              If an account exists for <span className="font-medium text-foreground">{email.trim()}</span>,
              we&apos;ve sent a link to reset your password. Check your inbox.
            </p>
            <Link href="/login" className="mt-6 inline-block text-sm font-medium text-accent hover:underline">
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter your email and we&apos;ll send you a link to set a new password.
            </p>
            <form onSubmit={onSubmit} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Email</span>
                <Input type="email" autoComplete="email" name="email" value={email} onChange={setEmail} placeholder="you@company.com" />
              </label>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || !email.trim()}>
                {loading ? "Sending…" : "Send reset link"}
              </Button>
            </form>
            <p className="mt-6 text-center text-sm text-muted-foreground">
              Remembered it?{" "}
              <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
