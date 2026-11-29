import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/home", "/login", "/signup", "/onboarding", "/auth/callback", "/forgot-password", "/docs"];

// API prefixes reachable without a session:
//   /api/invite/  invite landing page metadata, read before signing in
//   /api/cron/    called by pg_cron, which has a shared secret and no session
//
// "Session-exempt" is not "unguarded": /api/cron/* does its own constant-time
// CRON_SECRET check and 401s without it. It has to be listed here because this
// gate runs first and would otherwise reject the scheduler before the route
// could authenticate it.
//
// Everything else under /api fails closed with 401 when unauthenticated.
const PUBLIC_API_PREFIXES = ["/api/invite/", "/api/cron/"];

/**
 * Refreshes Supabase session and enforces auth redirects.
 * @param {NextRequest} request - Incoming request
 * @returns {NextResponse} Response with updated cookies
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  // Verify the JWT locally against the cached JWKS (ES256) — no network call on
  // the common path. Only fall back to the network getUser() when there's no
  // valid access token, which also refreshes an expired session and updates the
  // response cookies.
  const { data: claims } = await supabase.auth.getClaims();
  let userId = claims?.claims?.sub as string | undefined;
  if (!userId) {
    const { data } = await supabase.auth.getUser();
    userId = data.user?.id;
  }
  const user = userId ? { id: userId } : null;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some(p => path === p || path.startsWith(`${p}/`))
    || path.startsWith("/invite/");
  const isApi = path.startsWith("/api/");

  if (!user && isApi && !PUBLIC_API_PREFIXES.some(p => path.startsWith(p))) {
    // Default-deny: routes also re-check auth, but a forgotten check must
    // fail closed here instead of silently exposing the endpoint.
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Logged-out visitors at the root see the marketing homepage, not a login wall.
  if (!user && path === "/") {
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    return NextResponse.redirect(url);
  }

  if (!user && !isPublic && !isApi) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (user && (path === "/login" || path === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
