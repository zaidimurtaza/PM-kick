"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { Button, Input, Label } from "@/components/ui";
import { GoogleSignIn } from "@/components/google-sign-in";

type Step = "form" | "verify";

/**
 * Sign up with email/password. If the project requires email confirmation,
 * signUp returns no session — we then show a verification step (OTP code or the
 * emailed link) before continuing to onboarding.
 */
export default function SignupPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("form");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const emailRedirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim() }, emailRedirectTo },
    });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    // Session present => email confirmation is disabled; go straight to onboarding.
    if (data.session) {
      router.push("/onboarding");
      router.refresh();
      return;
    }
    // No session => confirmation required. Move to the verify step.
    setNotice(`We sent a verification code and link to ${email.trim()}.`);
    setStep("verify");
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();
    const { data, error: err } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: otp.trim(),
      type: "signup",
    });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    if (data.session) {
      router.push("/onboarding");
      router.refresh();
    } else {
      setError("Could not establish a session. Try the link in your email instead.");
    }
  }

  async function onResend() {
    setLoading(true);
    setError("");
    setNotice("");
    const supabase = createClient();
    const { error: err } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo },
    });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    setNotice(`New code sent to ${email.trim()}.`);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-lg">
        {step === "form" ? (
          <>
            <h1 className="text-2xl font-semibold">Create your account</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Step 1 of 2 — then you&apos;ll set up your organization.
            </p>
            <GoogleSignIn label="Sign up with Google" />
            <form onSubmit={onSubmit} className="mt-6 space-y-4">
              <Label>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Full name</span>
                <Input autoComplete="name" name="name" value={fullName} onChange={setFullName} placeholder="Jane Doe" />
              </Label>
              <Label>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Work email</span>
                <Input type="email" autoComplete="email" name="email" value={email} onChange={setEmail} placeholder="you@company.com" />
              </Label>
              <Label>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Password</span>
                <Input type="password" autoComplete="new-password" name="new-password" value={password} onChange={setPassword} placeholder="Min. 8 characters" />
              </Label>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || !email.trim() || !password}>
                {loading ? "Creating account…" : "Continue"}
              </Button>
            </form>
            <p className="mt-6 text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold">Verify your email</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter the 6-digit code we emailed you, or click the verification link in that email.
            </p>
            {notice && <p className="mt-3 text-sm text-emerald-600">{notice}</p>}
            <form onSubmit={onVerify} className="mt-6 space-y-4">
              <Label>
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Verification code</span>
                <Input inputMode="numeric" autoComplete="one-time-code" name="otp" value={otp} onChange={setOtp} placeholder="123456" />
              </Label>
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || otp.trim().length < 6}>
                {loading ? "Verifying…" : "Verify & continue"}
              </Button>
            </form>
            <div className="mt-6 flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={onResend}
                disabled={loading}
                className="font-medium text-accent hover:underline disabled:opacity-50"
              >
                Resend code
              </button>
              <button
                type="button"
                onClick={() => { setStep("form"); setError(""); setNotice(""); setOtp(""); }}
                className="text-muted-foreground hover:underline"
              >
                Change email
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
