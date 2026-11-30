import { createClient } from "@supabase/supabase-js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { AuthError, NeedsOnboardingError, loadUserContext } from "@/lib/auth";
import { mcpInstructions, registerAgentTools } from "@/lib/agent/mcp";
import { ApiError, rateLimit } from "@/lib/validate";

/**
 * MCP endpoint for external agents: https://<host>/api/mcp[?org=<slug>]
 *
 * Auth is Supabase's OAuth 2.1 server. The agent finds it through
 * /.well-known/oauth-protected-resource/api/mcp, the user approves on
 * /oauth/consent, and the agent then sends the issued access token as a Bearer
 * header. The middleware lets this path through without a cookie session; the
 * token check below is the gate.
 */

const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/api/mcp";

// Stateless client: verifies bearer tokens only, never stores a session.
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
);

/**
 * Reads a JWT payload. Only called after Supabase has verified the token.
 * @param {string} token - JWT
 * @returns {Record<string, unknown>} Claims
 */
function jwtClaims(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
}

/**
 * Accepts only access tokens issued through the OAuth flow (they carry a
 * client_id claim), so a user can see and revoke every connected agent.
 * getUser() asks Supabase Auth directly, so revoked sessions stop working at once.
 * @param {Request} _req - Incoming request
 * @param {string} [token] - Bearer token
 * @returns {Promise<AuthInfo|undefined>} Auth info, or undefined to send a 401 challenge
 */
async function verifyToken(_req: Request, token?: string): Promise<AuthInfo | undefined> {
  if (!token) return undefined;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return undefined;

  const claims = jwtClaims(token);
  const clientId = typeof claims.client_id === "string" ? claims.client_id : undefined;
  if (!clientId) return undefined;

  return {
    token,
    clientId,
    scopes: typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [],
    expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
    extra: { userId: data.user.id },
  };
}

const handler = withMcpAuth(
  async (req: Request) => {
    const userId = req.auth?.extra?.userId as string;
    const org = new URL(req.url).searchParams.get("org") ?? undefined;

    let user;
    try {
      rateLimit(`mcp:${userId}`, 120, 60_000);
      user = await loadUserContext(userId, org, true);
    } catch (e) {
      if (e instanceof NeedsOnboardingError) {
        return Response.json({ error: "Finish setting up your Pulse workspace before connecting an agent." }, { status: 403 });
      }
      if (e instanceof AuthError) return Response.json({ error: e.message }, { status: 403 });
      if (e instanceof ApiError) return Response.json({ error: e.message }, { status: e.status });
      throw e;
    }

    // A fresh server per request, holding tools bound to this user.
    return createMcpHandler(server => registerAgentTools(server, user), {
      serverInfo: { name: "pulse", version: "1.0.0" },
      instructions: mcpInstructions(user),
    })(req);
  },
  verifyToken,
  { required: true, resourceMetadataPath: RESOURCE_METADATA_PATH },
);

export { handler as GET, handler as POST, handler as DELETE };
