"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input, Label, LoadingState } from "@/components/ui";

interface InviteInfo {
  email: string;
  organizationName: string;
  claimable: boolean;
}

/**
 * Accept an organization invitation.
 *
 * Invited users already exist in auth (created passwordless when invited), so
 * the generic signup path fails with "already registered". Instead:
 *  - Already signed in as the invited email -> one-click Accept.
 *  - Not signed in & claimable              -> set a password right here, then
 *    we sign them in and drop them into the org (no magic link needed).
 *  - Not signed in & the email owns a real account -> send them to sign in.
 */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null | undefined>(undefined); // undefined = unknown
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  // Load the invite + the current session in one effect (state set in callbacks
  // only — no synchronous setState in the effect body).
  useEffect(() => {
    let alive = true;
    (async () => {
      const [inviteRes, sess] = await Promise.all([
        fetch(`/api/invite/${token}`).then(r => r.json()).catch(() => ({ error: "Invalid invitation" })),
        createClient().auth.getUser(),
      ]);
      if (!alive) return;
      if (inviteRes.error) setLoadError(inviteRes.error);
      else setInfo(inviteRes);
      setSessionEmail(sess.data.user?.email ?? null);
    })();
    return () => { alive = false; };
  }, [token]);

  const signedInMatches = !!info && !!sessionEmail && sessionEmail.toLowerCase() === info.email.toLowerCase();
  const signedInOther = !!sessionEmail && !!info && !signedInMatches;

  /** Accept when already signed in as the invited email. */
  async function acceptSignedIn() {
    setBusy(true); setError("");
    const res = await fetch(`/api/invite/${token}`, { method: "POST" });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(d.error || "Could not accept the invitation."); return; }
    router.push(d.next || "/dashboard");
    router.refresh();
  }

  /** Claim the account: set a password, then sign in and enter the org. */
  async function claimAndJoin(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { setError("Choose a password of at least 8 characters."); return; }
    setBusy(true); setError("");
    const res = await fetch(`/api/invite/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, fullName }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      setError(d.error || "Could not accept the invitation.");
      return;
    }
    // Password is set + membership applied — sign in to land in the org.
    const { error: signInErr } = await createClient().auth.signInWithPassword({ email: d.email, password });
    setBusy(false);
    if (signInErr) {
      setError("Account is ready — please sign in.");
      router.push(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  async function signOut() {
    await createClient().auth.signOut();
    setSessionEmail(null);
  }

  const shell = (children: React.ReactNode) => (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">{children}</div>
    </div>
  );

  if (loadError) {
    return shell(
      <div className="text-center">
        <h1 className="text-xl font-semibold">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{loadError} — it may have expired or already been used.</p>
        <Link href="/login" className="mt-4 inline-block text-accent hover:underline">Go to sign in</Link>
      </div>,
    );
  }
  if (!info || sessionEmail === undefined) {
    return shell(<LoadingState />);
  }

  return shell(
    <>
      <h1 className="text-xl font-semibold">You&apos;re invited</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Join <span className="font-medium text-foreground">{info.organizationName}</span>{" "}
        as <span className="font-medium">{info.email}</span>
      </p>

      {/* Signed in as the invited person */}
      {signedInMatches && (
        <Button className="mt-6 w-full" onClick={acceptSignedIn} disabled={busy}>
          {busy ? "Joining…" : `Accept & enter ${info.organizationName}`}
        </Button>
      )}

      {/* Signed in as someone else */}
      {signedInOther && (
        <div className="mt-6">
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            You&apos;re signed in as {sessionEmail}. This invite is for {info.email}.
          </p>
          <Button variant="secondary" className="mt-3 w-full" onClick={signOut} disabled={busy}>
            Sign out to accept
          </Button>
        </div>
      )}

      {/* Not signed in — claim with a password */}
      {!sessionEmail && info.claimable && (
        <form onSubmit={claimAndJoin} className="mt-6 space-y-4">
          <p className="text-sm text-muted-foreground">Set a password to join.</p>
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Full name</span>
            <Input autoComplete="name" name="name" value={fullName} onChange={setFullName} placeholder="Jane Doe" />
          </Label>
          <Label>
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Password</span>
            <Input type="password" autoComplete="new-password" name="new-password" value={password} onChange={setPassword} placeholder="Min. 8 characters" />
          </Label>
          <Button type="submit" className="w-full" disabled={busy || password.length < 8}>
            {busy ? "Joining…" : `Accept & join ${info.organizationName}`}
          </Button>
        </form>
      )}

      {/* Not signed in — the email already owns an account */}
      {!sessionEmail && !info.claimable && (
        <div className="mt-6">
          <p className="text-sm text-muted-foreground">This email already has an account. Sign in to accept.</p>
          <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>
            <Button className="mt-3 w-full">Sign in to accept</Button>
          </Link>
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
    </>,
  );
}
