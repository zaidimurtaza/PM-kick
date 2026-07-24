"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/**
 * Accept org invitation.
 */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [info, setInfo] = useState<{ email: string; organizationName: string } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/invite/${token}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) setError(d.error);
        else setInfo(d);
      })
      .catch(() => setError("Invalid invitation"));
  }, [token]);

  async function accept() {
    setLoading(true);
    const res = await fetch(`/api/invite/${token}`, { method: "POST" });
    setLoading(false);
    if (res.status === 401) {
      router.push(`/signup?invite=${token}&email=${encodeURIComponent(info?.email ?? "")}`);
      return;
    }
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Failed to accept");
      return;
    }
    // Invited users arrive passwordless — let them set one before landing.
    router.push("/set-password?next=/dashboard");
  }

  if (error && !info) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="text-center">
          <p className="text-red-600">{error}</p>
          <Link href="/login" className="mt-4 inline-block text-accent hover:underline">Sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-lg">
        <h1 className="text-xl font-semibold">You&apos;re invited</h1>
        {info && (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Join <span className="font-medium text-foreground">{info.organizationName}</span>
              {" "}as <span className="font-medium">{info.email}</span>
            </p>
            <Button className="mt-6 w-full" onClick={accept} disabled={loading}>
              {loading ? "Joining…" : "Accept invitation"}
            </Button>
          </>
        )}
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
