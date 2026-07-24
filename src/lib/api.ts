import { NextResponse } from 'next/server';
import { getCurrentUser, NeedsOnboardingError, unauthorizedResponse } from '@/lib/auth';
import { ApiError } from '@/lib/validate';
import type { CurrentUser } from '@/lib/types';

// The validation and team-authorization surface lives in ./validate (no Next
// imports, so it is unit-testable); re-exported here so routes keep importing
// everything from one place.
export * from '@/lib/validate';

/** Postgres SQLSTATEs that mean "the client sent something invalid", not "we broke". */
const PG_CLIENT_ERRORS: Record<string, { status: number; message: string }> = {
  "22P02": { status: 400, message: "Malformed identifier" },      // invalid text representation (bad uuid)
  "23503": { status: 400, message: "Referenced record does not exist" }, // FK violation
  "23505": { status: 409, message: "That record already exists" }, // unique violation
  "23514": { status: 400, message: "Value out of allowed range" }, // check violation
  "22003": { status: 400, message: "Number out of range" },
  "22007": { status: 400, message: "Malformed date" },
};

/**
 * Maps a thrown value onto a JSON response. Unknown errors are logged server-side
 * and generalised, so an internal message never reaches the client.
 * @param {unknown} e - Thrown value
 * @returns {Response} JSON error response
 */
export function toErrorResponse(e: unknown): Response {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  const code = (e as { code?: string } | null)?.code;
  if (code && PG_CLIENT_ERRORS[code]) {
    const { status, message } = PG_CLIENT_ERRORS[code]!;
    return NextResponse.json({ error: message }, { status });
  }
  console.error("[api] unhandled:", e);
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}

/**
 * Wraps a route handler with session resolution and error mapping. Replaces the
 * try/catch boilerplate that was duplicated in every route — and, more
 * importantly, guarantees a thrown error becomes a 4xx/500 JSON body instead of
 * an unhandled rejection.
 * @param {(user: CurrentUser) => Promise<Response>} fn - Handler receiving the session user
 * @returns {Promise<Response>} Route response
 */
export async function withAuth(fn: (user: CurrentUser) => Promise<Response>): Promise<Response> {
  let user: CurrentUser;
  try {
    user = await getCurrentUser();
  } catch (e) {
    if (e instanceof NeedsOnboardingError) {
      return NextResponse.json({ needsOnboarding: true }, { status: 403 });
    }
    return unauthorizedResponse();
  }
  try {
    return await fn(user);
  } catch (e) {
    return toErrorResponse(e);
  }
}

