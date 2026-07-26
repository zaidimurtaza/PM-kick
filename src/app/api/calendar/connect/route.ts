import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api";
import { buildConsentUrl } from "@/lib/calendar/google-client";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";

/**
 * Starts Google Calendar OAuth — redirects to Google consent screen.
 */
export async function GET() {
  return withAuth(async () => {
    const state = randomBytes(24).toString("hex");
    const jar = await cookies();
    jar.set("google-oauth-state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    });
    return NextResponse.redirect(buildConsentUrl(state));
  });
}
