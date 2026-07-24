"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input } from "@/components/ui";

/**
 * Set (or reset) the account password. Reached after accepting an invite —
 * where the user is passwordless — and from the password-recovery email link.
 * Requires an active session (established by /auth/callback or invite accept).
 */
export default function SetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function safeNext(): string {
    const raw = typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("next")
      : null;
    return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")
      ? raw
      : "/dashboard";
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setLoading(true);
    setError("");
    const supabase = createClient();
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    router.push(safeNext());
    router.refresh();
  }

  function skip() {
    router.push(safeNext());
    router.refresh();
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        <h1 className="text-2xl font-semibold">Set your password</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Choose a password so you can sign in with your email next time.
        </p>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">New password</span>
            <Input type="password" autoComplete="new-password" name="new-password" value={password} onChange={setPassword} placeholder="Min. 8 characters" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Confirm password</span>
            <Input type="password" autoComplete="new-password" name="confirm-password" value={confirm} onChange={setConfirm} placeholder="Re-enter password" />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading || !password}>
            {loading ? "Saving…" : "Save password"}
          </Button>
        </form>
        <button
          type="button"
          onClick={skip}
          className="mt-4 w-full text-center text-sm text-muted-foreground hover:underline"
        >
          Skip for now
        </button>
      </div>
    </div>
  );
}
