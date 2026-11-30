"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";

type Details = {
  authorizationId: string;
  clientName: string;
  clientUri: string;
  email: string;
};

/**
 * OAuth consent screen. Supabase Auth sends the user here (the "Authorization
 * Path" in the dashboard) when an external agent such as Claude or Cursor asks
 * to connect. The middleware has already sent logged-out users through /login.
 */
function Consent() {
  const authorizationId = useSearchParams().get("authorization_id");
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authorizationId) return;
    let cancelled = false;
    createClient().auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err || !data) {
        setError(err?.message ?? "This connection request is invalid or has expired.");
        return;
      }
      // Already approved earlier: Supabase returns the redirect straight away.
      if (!("authorization_id" in data)) {
        window.location.href = data.redirect_url;
        return;
      }
      setDetails({
        authorizationId: data.authorization_id,
        clientName: data.client.name || "An application",
        clientUri: data.client.uri,
        email: data.user.email,
      });
    });
    return () => { cancelled = true; };
  }, [authorizationId]);

  async function decide(approve: boolean) {
    if (!details) return;
    setBusy(true);
    const oauth = createClient().auth.oauth;
    const { data, error: err } = approve
      ? await oauth.approveAuthorization(details.authorizationId, { skipBrowserRedirect: true })
      : await oauth.denyAuthorization(details.authorizationId, { skipBrowserRedirect: true });
    if (err || !data) {
      setBusy(false);
      setError(err?.message ?? "Something went wrong. Start the connection again from your agent.");
      return;
    }
    window.location.href = data.redirect_url;
  }

  const message = !authorizationId ? "Missing authorization request. Start the connection again from your agent." : error;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        {message ? (
          <>
            <h1 className="text-xl font-semibold">Can&apos;t connect</h1>
            <p className="mt-2 text-sm text-muted-foreground">{message}</p>
          </>
        ) : !details ? (
          <p className="text-sm text-muted-foreground">Loading connection request…</p>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Connect {details.clientName} to Pulse</h1>
            {details.clientUri && (
              <p className="mt-1 truncate text-xs text-muted-foreground">{details.clientUri}</p>
            )}
            <p className="mt-4 text-sm text-muted-foreground">
              {details.clientName} will be able to read and change your workspace as{" "}
              <span className="font-medium text-foreground">{details.email}</span>: projects, tasks,
              sprints, issues and calendar. It gets exactly the access your role has, nothing more.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">Only continue if you started this from your own agent.</p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => decide(false)}
                className="flex-1 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
              >
                Deny
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => decide(true)}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {busy ? "Connecting…" : "Allow"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function ConsentPage() {
  return (
    <Suspense>
      <Consent />
    </Suspense>
  );
}
