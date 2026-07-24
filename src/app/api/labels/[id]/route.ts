import { NextResponse } from "next/server";
import { withAuth, readJson, requireUuid, optionalString, forbidden, notFound } from "@/lib/api";
import { updateLabel, deleteLabel } from "@/lib/store";
import type { LabelColor } from "@/lib/types";

const COLORS: readonly LabelColor[] = [
  "amber", "blue", "green", "red", "violet", "cyan", "pink", "orange", "teal", "slate",
];

/** Renames / recolours a label. Restricted to PM/admin (label taxonomy is shared). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (user.role !== "admin" && user.role !== "pm") throw forbidden("Only a lead or admin can edit labels");
    const { id } = await params;
    requireUuid(id, "label id");
    const body = await readJson(request);
    const name = optionalString(body.name, "name", 40);
    const color = typeof body.color === "string" && COLORS.includes(body.color as LabelColor)
      ? body.color as LabelColor : undefined;
    const label = await updateLabel(id, user.tenantId, { name, color });
    if (!label) throw notFound("Label not found");
    return NextResponse.json({ label });
  });
}

/** Deletes a label and detaches it from all tasks. PM/admin only. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async (user) => {
    if (user.role !== "admin" && user.role !== "pm") throw forbidden("Only a lead or admin can delete labels");
    const { id } = await params;
    requireUuid(id, "label id");
    const removed = await deleteLabel(id, user.tenantId);
    if (!removed) throw notFound("Label not found");
    return NextResponse.json({ deleted: true });
  });
}
