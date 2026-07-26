import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getCurrentUser, NeedsOnboardingError } from "@/lib/auth";
import { exchangeCode } from "@/lib/calendar/google-client";
import { saveOAuthTokens } from "@/lib/calendar/calendar.service";

/**
 * Builds an absolute redirect URL from the incoming request origin.
 * @param {Request} req - Incoming OAuth callback request
 * @param {string} path - Path + query to redirect to
 * @returns {URL} Absolute redirect target
 */
function redirectTo(req: Request, path: string): URL {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "")
    ?? new URL(req.url).origin;
  return new URL(path, base);
}

/**
 * Google OAuth callback — exchanges code for tokens and redirects to calendar.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  if (oauthError) {
    return NextResponse.redirect(redirectTo(req, `/calendar?error=${encodeURIComponent(oauthError)}`));
  }

  const jar = await cookies();
  const savedState = jar.get("google-oauth-state")?.value;
  jar.delete("google-oauth-state");

  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(redirectTo(req, "/calendar?error=invalid_state"));
  }

  let user;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.redirect(redirectTo(req, "/onboarding"));
    }
    return NextResponse.redirect(redirectTo(req, "/login?next=/calendar"));
  }

  try {
    const tokens = await exchangeCode(code);
    if (!tokens.accessToken || !tokens.refreshToken) {
      return NextResponse.redirect(redirectTo(req, "/calendar?error=no_refresh_token"));
    }
    await saveOAuthTokens(user.id, tokens);
    return NextResponse.redirect(redirectTo(req, "/calendar?connected=1"));
  } catch (e) {
    console.error("[oauth/google/callback] token exchange failed:", e);
    return NextResponse.redirect(redirectTo(req, "/calendar?error=token_exchange_failed"));
  }
}
