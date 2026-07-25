"use client";

import { Suspense, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/client";
import { LoadingState } from "@/components/ui";

/**
 * Auth callback — runs in the BROWSER on purpose.
 *
 * Supabase's default email templates return the session in the URL *hash*
 * (`#access_token=…`), which a server route handler can never read. The browser
 * Supabase client auto-detects that hash (and a `?code=` / `?token_hash=` in the
 * query) and writes the session cookies, so we do the exchange here and then
 * forward to `next`.
 *
 * Recovery: if verification failed but this was an invitation, we still send the
 * user to the accept page — it has its own app-side token and can complete via
 * sign-up. Anything else lands on login with a clear message.
 */
function Callback() {
  const router = useRouter();

  useEffect(() => {
    let settled = false;
    const supabase = createClient();

    const params = new URLSearchParams(window.location.search);
    const rawNext = params.get("next") ?? "/dashboard";
    const next = rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/\\")
      ? rawNext
      : "/dashboard";

    // Supabase reports verification failures in the hash (server can't see it).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const failed = hash.get("error") || params.get("error");

    const finish = (dest: string) => {
      if (settled) return;
      settled = true;
      sub.subscription.unsubscribe();
      clearTimeout(timer);
      router.replace(dest);
    };

    const recover = () => finish(next.startsWith("/invite/") ? next : "/login?error=link");

    // Session may already be establishing from the hash; catch it when it lands.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish(next);
    });

    (async () => {
      const code = params.get("code");
      const tokenHash = params.get("token_hash");
      const type = params.get("type") as EmailOtpType | null;
      try {
        if (code) {
          await supabase.auth.exchangeCodeForSession(code);
        } else if (tokenHash && type) {
          await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
        }
        // Otherwise the implicit hash flow is auto-detected by the browser client.
      } catch {
        // fall through to the session check / recovery
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) finish(next);
      else if (failed) recover();
      // else: wait for onAuthStateChange or the timeout below.
    })();

    // Grace period for the hash to be parsed; then recover.
    const timer = setTimeout(recover, 4000);

    return () => {
      settled = true;
      sub.subscription.unsubscribe();
      clearTimeout(timer);
    };
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <LoadingState />
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background"><LoadingState /></div>}>
      <Callback />
    </Suspense>
  );
}
