import { NextResponse } from "next/server";
import { getUsers, updateMemberRates } from "@/lib/store";
import { dbOne } from "@/lib/db/query";
import { isOrgAdmin } from "@/lib/rbac";
import {
  withAuth, readJson, requireUuid, requireNumber, requireString, forbidden, badRequest, notFound,
} from "@/lib/api";

/** Rates are money: cap them so a typo cannot overflow NUMERIC(12,2). */
const MAX_RATE = 100_000;

interface OrgRatesRow {
  currency: string;
  default_cost_rate: string;
  default_bill_rate: string;
}

/**
 * Reads the workspace-level rate defaults.
 *
 * The SQL lives here rather than in a db service because the shared services
 * are owned elsewhere; it is a single org-scoped read of three columns.
 * @param {string} orgId - Tenant
 * @returns {Promise<{currency: string, defaultCostRate: number, defaultBillRate: number}>} Defaults
 */
async function readOrgRates(orgId: string) {
  const row = await dbOne<OrgRatesRow>(
    "SELECT currency, default_cost_rate, default_bill_rate FROM organizations WHERE id = $1",
    [orgId],
  );
  if (!row) throw notFound("Workspace not found");
  return {
    currency: row.currency,
    defaultCostRate: Number(row.default_cost_rate),
    defaultBillRate: Number(row.default_bill_rate),
  };
}

/**
 * Writes the workspace-level rate defaults. Absent fields are left untouched.
 * @param {string} orgId - Tenant
 * @param {object} updates - Partial defaults
 * @returns {Promise<{currency: string, defaultCostRate: number, defaultBillRate: number}>} Saved defaults
 */
async function writeOrgRates(orgId: string, updates: {
  currency?: string; defaultCostRate?: number; defaultBillRate?: number;
}) {
  const row = await dbOne<OrgRatesRow>(
    `UPDATE organizations SET
       currency = COALESCE($2, currency),
       default_cost_rate = COALESCE($3, default_cost_rate),
       default_bill_rate = COALESCE($4, default_bill_rate),
       updated_at = NOW()
     WHERE id = $1
     RETURNING currency, default_cost_rate, default_bill_rate`,
    [orgId, updates.currency ?? null, updates.defaultCostRate ?? null, updates.defaultBillRate ?? null],
  );
  if (!row) throw notFound("Workspace not found");
  return {
    currency: row.currency,
    defaultCostRate: Number(row.default_cost_rate),
    defaultBillRate: Number(row.default_bill_rate),
  };
}

/**
 * Reads an optional rate that supports being cleared. `null` means "inherit the
 * org default", which is a different intent from 0 (unpaid/internal) and from
 * omitting the field entirely (leave as-is).
 * @param {Record<string, unknown>} body - Request body
 * @param {string} field - Field name
 * @returns {number|null|undefined} Rate, inherit marker, or absent
 */
function rateField(body: Record<string, unknown>, field: string): number | null | undefined {
  if (!(field in body)) return undefined;
  const value = body[field];
  if (value === null || value === "") return null;
  return requireNumber(value, field, 0, MAX_RATE);
}

/**
 * GET /api/settings/rates — workspace defaults plus every member's override.
 * @returns {Promise<Response>} Defaults and member rate rows
 */
export async function GET() {
  return withAuth(async (user) => {
    if (!isOrgAdmin(user.orgRole)) throw forbidden("Requires an organization admin");

    const [defaults, members] = await Promise.all([
      readOrgRates(user.tenantId),
      getUsers(user.tenantId),
    ]);

    return NextResponse.json({
      ...defaults,
      members: members.map(m => ({
        id: m.id,
        name: m.name,
        email: m.email,
        role: m.role,
        team: m.team,
        costRate: m.costRate,
        billRate: m.billRate,
        weeklyHours: m.weeklyHours,
      })),
    });
  });
}

/**
 * PATCH /api/settings/rates — updates the workspace defaults, or one member's
 * override when `userId` is supplied.
 *
 * Changing a rate never rewrites history: existing time entries carry the rate
 * they were booked at, so this only affects hours logged from now on.
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} Updated defaults or member row
 */
export async function PATCH(request: Request) {
  return withAuth(async (user) => {
    if (!isOrgAdmin(user.orgRole)) throw forbidden("Requires an organization admin");

    const body = await readJson(request);

    if (body.userId !== undefined && body.userId !== null && body.userId !== "") {
      const userId = requireUuid(body.userId, "userId");
      const members = await getUsers(user.tenantId);
      if (!members.some(m => m.id === userId)) throw notFound("Member not found");

      const updates: { costRate?: number | null; billRate?: number | null; weeklyHours?: number } = {};
      const costRate = rateField(body, "costRate");
      if (costRate !== undefined) updates.costRate = costRate;
      const billRate = rateField(body, "billRate");
      if (billRate !== undefined) updates.billRate = billRate;
      if (body.weeklyHours !== undefined && body.weeklyHours !== null && body.weeklyHours !== "") {
        updates.weeklyHours = requireNumber(body.weeklyHours, "weeklyHours", 0, 168);
      }
      if (Object.keys(updates).length === 0) throw badRequest("No changes supplied");

      await updateMemberRates(user.tenantId, userId, updates);
      const updated = (await getUsers(user.tenantId)).find(m => m.id === userId);
      if (!updated) throw notFound("Member not found");
      return NextResponse.json({
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        team: updated.team,
        costRate: updated.costRate,
        billRate: updated.billRate,
        weeklyHours: updated.weeklyHours,
      });
    }

    const updates: { currency?: string; defaultCostRate?: number; defaultBillRate?: number } = {};
    if (body.currency !== undefined && body.currency !== null && body.currency !== "") {
      const currency = requireString(body.currency, "currency", 3).toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) throw badRequest("currency must be a 3-letter code, e.g. USD");
      updates.currency = currency;
    }
    if (body.defaultCostRate !== undefined && body.defaultCostRate !== null && body.defaultCostRate !== "") {
      updates.defaultCostRate = requireNumber(body.defaultCostRate, "defaultCostRate", 0, MAX_RATE);
    }
    if (body.defaultBillRate !== undefined && body.defaultBillRate !== null && body.defaultBillRate !== "") {
      updates.defaultBillRate = requireNumber(body.defaultBillRate, "defaultBillRate", 0, MAX_RATE);
    }
    if (Object.keys(updates).length === 0) throw badRequest("No changes supplied");

    return NextResponse.json(await writeOrgRates(user.tenantId, updates));
  });
}
