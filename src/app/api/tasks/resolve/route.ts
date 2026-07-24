import { NextResponse } from "next/server";
import { withAuth, badRequest } from "@/lib/api";
import { resolveTaskRefs, resolveTaskRefsByIds } from "@/lib/store";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves task references for badges/chips, org-scoped. Accepts human keys
 * and/or task ids (the latter come from pasted task URLs).
 *
 * GET /api/tasks/resolve?keys=ENG-1,ENG-2&ids=<uuid>,<uuid>
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} `{ refs: TaskRef[] }`
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    const params = new URL(request.url).searchParams;
    const keys = (params.get("keys") ?? "").split(",").map(k => k.trim()).filter(Boolean).slice(0, 50);
    const ids = (params.get("ids") ?? "").split(",").map(k => k.trim()).filter(k => UUID_RE.test(k)).slice(0, 50);
    if (!keys.length && !ids.length) throw badRequest("Provide task keys or ids");
    const [byKey, byId] = await Promise.all([
      keys.length ? resolveTaskRefs(user.tenantId, keys) : Promise.resolve([]),
      ids.length ? resolveTaskRefsByIds(user.tenantId, ids) : Promise.resolve([]),
    ]);
    // De-dupe by id in case a key and its url were both passed.
    const seen = new Set<string>();
    const refs = [...byKey, ...byId].filter(r => (seen.has(r.id) ? false : seen.add(r.id)));
    return NextResponse.json({ refs });
  });
}
