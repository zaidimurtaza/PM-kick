import { NextResponse } from "next/server";
import { getPreferences, savePreferences } from "@/lib/db/email.db.service";
import {
  DELIVERY_MODES, EVENT_CATALOG, normalizePreferences,
  type DeliveryMode, type EmailPreferences,
} from "@/lib/email/events";
import { renderSample, SAMPLE_KINDS } from "@/lib/email/samples";
import { isEmailConfigured, sendEmail } from "@/lib/email/transport";
import { withAuth, readJson, requireEnum, rateLimit, badRequest } from "@/lib/api";

/**
 * Per-member email preferences for the active workspace.
 *
 * Preferences are personal, so there is no role gate: every member manages their
 * own, and nobody can read or write anybody else's — the row is always keyed on
 * the session user.
 */

/** Merges a partial patch over the stored preferences. Unknown keys are ignored. */
function applyPatch(current: EmailPreferences, patch: Record<string, unknown>): EmailPreferences {
  const events = { ...current.events };
  const patched = (patch.events ?? {}) as Record<string, unknown>;
  for (const meta of EVENT_CATALOG) {
    if (patched[meta.type] === undefined) continue;
    events[meta.type] = requireEnum(patched[meta.type], DELIVERY_MODES, `events.${meta.type}`) as DeliveryMode;
  }
  return normalizePreferences({
    events,
    dailyDigest: typeof patch.dailyDigest === "boolean" ? patch.dailyDigest : current.dailyDigest,
    weeklyDigest: typeof patch.weeklyDigest === "boolean" ? patch.weeklyDigest : current.weeklyDigest,
  });
}

/**
 * @returns {Promise<Response>} JSON `{ preferences, catalog, configured }`
 */
export async function GET() {
  return withAuth(async (user) => {
    const preferences = await getPreferences(user.tenantId, user.id);
    return NextResponse.json({
      preferences,
      // The catalog ships with the response so the settings UI never hardcodes
      // the event list and can never drift from the sender.
      catalog: EVENT_CATALOG,
      modes: DELIVERY_MODES,
      sampleKinds: SAMPLE_KINDS,
      configured: isEmailConfigured(),
    });
  });
}

/**
 * Updates the caller's own preferences.
 * @param {Request} request - JSON body with any subset of `{ events, dailyDigest, weeklyDigest }`
 * @returns {Promise<Response>} Stored preferences
 */
export async function PATCH(request: Request) {
  return withAuth(async (user) => {
    const body = await readJson(request);
    const current = await getPreferences(user.tenantId, user.id);
    const preferences = await savePreferences(user.tenantId, user.id, applyPatch(current, body));
    return NextResponse.json({ preferences });
  });
}

/**
 * Sends one sample email to the caller's own address, so a template can be
 * checked in a real inbox without waiting for the event to happen.
 * @param {Request} request - JSON body with `{ kind }`
 * @returns {Promise<Response>} `{ sent: true }`
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    rateLimit(`email-test:${user.id}`, 5, 60_000);
    if (!isEmailConfigured()) throw badRequest("Email transport is not configured");

    const body = await readJson(request);
    const kind = requireEnum(body.kind, SAMPLE_KINDS, "kind");

    const message = renderSample(kind, user.name, user.tenantName ?? "Pulse");
    const result = await sendEmail({ to: user.email, ...message });
    if (!result.ok) throw badRequest(result.error ?? "Could not send the test email");

    return NextResponse.json({ sent: true, to: user.email });
  });
}
