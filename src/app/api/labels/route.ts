import { NextResponse } from "next/server";
import { withAuth, readJson, requireString, forbidden } from "@/lib/api";
import { listLabels, createLabel } from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import type { LabelColor } from "@/lib/types";

const COLORS: readonly LabelColor[] = [
  "amber", "blue", "green", "red", "violet", "cyan", "pink", "orange", "teal", "slate",
];

/**
 * Lists the org's labels with usage counts. Any member who can see work may
 * read them (they appear on tasks).
 */
export async function GET() {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "teams") && user.role !== "viewer") throw forbidden();
    const labels = await listLabels(user.tenantId);
    return NextResponse.json({ labels });
  });
}

/**
 * Creates (or upserts) a label. Anyone who can create work can add a label,
 * so tagging isn't blocked behind an admin.
 */
export async function POST(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "teams")) throw forbidden("You cannot create labels");
    const body = await readJson(request);
    const name = requireString(body.name, "name", 40);
    const color = typeof body.color === "string" && COLORS.includes(body.color as LabelColor)
      ? body.color as LabelColor : undefined;
    const label = await createLabel(user.tenantId, name, color);
    return NextResponse.json({ label }, { status: 201 });
  });
}
