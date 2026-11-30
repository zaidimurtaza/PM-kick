import { generateProtectedResourceMetadata, getPublicOrigin, metadataCorsOptionsRequestHandler } from "mcp-handler";

/**
 * OAuth Protected Resource Metadata (RFC 9728) for the MCP endpoint. Tells an
 * agent that /api/mcp is protected by this project's Supabase Auth server.
 *
 * Served at /.well-known/oauth-protected-resource/api/mcp (the path the 401
 * challenge from /api/mcp points to) and at the bare path, which some clients
 * try first.
 */
export function GET(req: Request): Response {
  const metadata = generateProtectedResourceMetadata({
    authServerUrls: [`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`],
    resourceUrl: `${getPublicOrigin(req)}/api/mcp`,
    additionalMetadata: { resource_name: "Pulse" },
  });
  return Response.json(metadata, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "max-age=3600",
    },
  });
}

export const OPTIONS = metadataCorsOptionsRequestHandler();
