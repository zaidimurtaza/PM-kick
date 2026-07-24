import { NextResponse } from "next/server";
import {
  getAllProjects, getTimeEntries, getUsers, getTeams, getProjectSpendSummary, getEffectiveRates,
} from "@/lib/store";
import { canAccess } from "@/lib/rbac";
import { withAuth, parsePagination, optionalUuid, forbidden } from "@/lib/api";
import { canLogForOthers, optionalBoolean, serializeEntry } from "../time-entries/shared";

/** Money rounded to cents — avoids 0.30000000000000004 leaking into the UI. */
function money(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * GET /api/financials — portfolio budget vs actual, joined with the real
 * time-entry ledger.
 *
 * `projects.budget_spent` only knows internal cost; margin needs the billable
 * side too, which is why the per-project rollup comes from
 * `getProjectSpendSummary` rather than from the denormalised column.
 * @param {Request} request - Incoming request
 * @returns {Promise<Response>} Projects with cost/billed/margin, ledger page and totals
 */
export async function GET(request: Request) {
  return withAuth(async (user) => {
    if (!canAccess(user.role, "financials")) throw forbidden();

    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePagination(searchParams, 25);
    const projectId = optionalUuid(searchParams.get("projectId") ?? undefined, "projectId") ?? undefined;
    const billable = optionalBoolean(searchParams.get("billable") ?? undefined, "billable");

    const [allProjects, members, teams, spendRows, rates] = await Promise.all([
      getAllProjects(user.tenantId),
      getUsers(user.tenantId),
      getTeams(user.tenantId),
      getProjectSpendSummary(user.tenantId),
      getEffectiveRates(user.tenantId, user.id),
    ]);

    // One lookup table per dimension instead of a query per row.
    const userNames = new Map(members.map(m => [m.id, m.name]));
    const teamsById = new Map(teams.map(t => [t.id, t]));
    const spendByProject = new Map(spendRows.map(r => [r.project_id, {
      hours: Number(r.hours),
      cost: Number(r.cost),
      billed: Number(r.billed),
    }]));

    const projects = allProjects.map(p => {
      const spend = spendByProject.get(p.id) ?? { hours: 0, cost: 0, billed: 0 };
      const margin = spend.billed - spend.cost;
      const team = teamsById.get(p.teamId);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        healthColor: p.healthColor,
        budgetTotal: p.budgetTotal,
        budgetSpent: p.budgetSpent,
        remaining: p.budgetTotal - p.budgetSpent,
        percentUsed: p.budgetTotal > 0 ? Math.round((p.budgetSpent / p.budgetTotal) * 100) : 0,
        ownerName: userNames.get(p.ownerId) ?? "Unassigned",
        teamId: p.teamId,
        teamName: team?.name ?? "Unassigned",
        teamSlug: team?.slug ?? "",
        hours: spend.hours,
        cost: money(spend.cost),
        billed: money(spend.billed),
        margin: money(margin),
        marginPercent: spend.billed > 0 ? Math.round((margin / spend.billed) * 100) : 0,
      };
    });

    const portfolio = projects.reduce((acc, p) => ({
      budgetTotal: acc.budgetTotal + p.budgetTotal,
      budgetSpent: acc.budgetSpent + p.budgetSpent,
      hours: acc.hours + p.hours,
      cost: acc.cost + p.cost,
      billed: acc.billed + p.billed,
    }), { budgetTotal: 0, budgetSpent: 0, hours: 0, cost: 0, billed: 0 });
    const portfolioMargin = portfolio.billed - portfolio.cost;

    const timeResult = await getTimeEntries(user.tenantId, { projectId, billable, page, pageSize });
    const projectNames = new Map(allProjects.map(p => [p.id, p.name]));

    return NextResponse.json({
      currency: rates.currency,
      projects,
      totals: {
        ...portfolio,
        cost: money(portfolio.cost),
        billed: money(portfolio.billed),
        margin: money(portfolioMargin),
        marginPercent: portfolio.billed > 0 ? Math.round((portfolioMargin / portfolio.billed) * 100) : 0,
      },
      timeEntries: timeResult.rows.map(t => serializeEntry(t, user, userNames, projectNames)),
      timeTotal: timeResult.total,
      timePage: timeResult.page,
      timePageSize: timeResult.pageSize,
      timeTotals: {
        hours: timeResult.totals.hours,
        cost: money(timeResult.totals.cost),
        billed: money(timeResult.totals.billed),
      },
      canLogForOthers: canLogForOthers(user),
      people: members.map(m => ({ id: m.id, name: m.name })),
    });
  });
}
