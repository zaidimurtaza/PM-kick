import { NextResponse } from "next/server";
import { isOrgAdmin } from "@/lib/rbac";
import { dbOne } from "@/lib/db/query";
import { withAuth, requireUuid, forbidden, notFound } from "@/lib/api";

/**
 * Marks a pending invitation as revoked. The UPDATE is scoped to the caller's
 * organization and to `status = 'pending'`, so it doubles as the authorization
 * check: an admin of another org cannot flip someone else's invite, and an
 * already-accepted membership cannot be undone through this route.
 * @param {string} id - Invitation id
 * @param {string} orgId - Caller's organization
 * @returns {Promise<boolean>} Whether a pending invitation was revoked
 */
async function revoke(id: string, orgId: string): Promise<boolean> {
  const row = await dbOne<{ id: string }>(
    `UPDATE invitations SET status = 'revoked'
     WHERE id = $1 AND organization_id = $2 AND status = 'pending'
     RETURNING id`,
    [id, orgId],
  );
  return Boolean(row);
}

/**
 * Revokes a pending invitation (org admins only).
 * @returns {Promise<Response>} JSON `{ ok: true, id, status }`
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!isOrgAdmin(user.orgRole)) throw forbidden();
    const { id } = await params;
    const inviteId = requireUuid(id, "invitation id");
    if (!await revoke(inviteId, user.tenantId)) throw notFound("Pending invitation not found");
    return NextResponse.json({ ok: true, id: inviteId, status: "revoked" });
  });
}

/**
 * Alias for {@link DELETE} — clients that cannot send a DELETE can PATCH the
 * invitation instead. Revoking is the only supported mutation.
 * @returns {Promise<Response>} JSON `{ ok: true, id, status }`
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return DELETE(request, ctx);
}
