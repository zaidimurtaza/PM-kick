import { NextResponse } from "next/server";
import { getTasksForFile } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { withAuth, forbidden } from "@/lib/api";

/**
 * Tasks an existing file node is attached to. Org-scoped via `getTasksForFile`
 * (filters on the caller's tenant), gated by the files read permission.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "files")) throw forbidden();
    const { id } = await params;
    const tasks = await getTasksForFile(id, user.tenantId);
    return NextResponse.json({ tasks });
  });
}
