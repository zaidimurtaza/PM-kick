"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, LoadingState } from "@/components/ui";

interface InviteInfo {
  email: string;
  organizationName: string;
}

/**
 * Accept an organization invitation.
 *
 * Invited users already exist in auth (created passwordless when invited), so
 * the generic signup path fails with "already registered". Instead:
 *  - Already signed in as the invited email -> one-click Accept.
 *  - Not signed in -> send them to sign in; if they have no password yet,
 *    "Forgot password" on that page sets one via Supabase's standard,
 *    resend-safe recovery flow, then they land back here signed in.
 */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null | undefined>(undefined); // undefined = unknown
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setupLinkSent, setSetupLinkSent] = useState(false);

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

  async function signOut() {
    await createClient().auth.signOut();
    setSessionEmail(null);
  }

  /**
   * First-time invitees never had a password to forget — this sends the same
   * account-setup link as "forgot password" (Supabase's recovery flow: works
   * on a passwordless account, always resendable, no dead-end state), but
   * framed as what it actually is here: setting a password to join.
   */
  async function sendSetupLink() {
    if (!info) return;
    setBusy(true); setError("");
    const setPasswordUrl = `/set-password?next=${encodeURIComponent(`/invite/${token}`)}`;
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(setPasswordUrl)}`;
    const { error: err } = await createClient().auth.resetPasswordForEmail(info.email, { redirectTo });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setSetupLinkSent(true);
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

      {/* Not signed in, first time setting up */}
      {!sessionEmail && !setupLinkSent && (
        <div className="mt-6 space-y-3">
          <p className="text-sm text-muted-foreground">
            You&apos;re new here. We&apos;ll email {info.email} a link to set a password and join.
          </p>
          <Button className="w-full" onClick={sendSetupLink} disabled={busy}>
            {busy ? "Sending…" : "Set password & join"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="font-medium text-accent hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      )}

      {/* Setup link sent */}
      {!sessionEmail && setupLinkSent && (
        <div className="mt-6">
          <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
            Check {info.email} for a link to set your password. It&apos;ll bring you right back here.
          </p>
        </div>
      )}

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
    </>,
  );
}
