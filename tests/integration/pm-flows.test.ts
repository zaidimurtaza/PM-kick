/**
 * Integration tests against a REAL database.
 *
 * These exercise the write paths that the product was missing — backlog
 * ordering, sprint membership, status history, and the time-entry → cost
 * roll-up — because those are exactly the behaviours a unit test with a mocked
 * client would happily pass while the SQL was wrong.
 *
 * Everything is created inside a throwaway organization and removed in the
 * final teardown (org delete cascades). Run with `npm run test:integration`;
 * excluded from `npm test` so CI stays hermetic.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { dbOne, dbQuery, getPool } from "../../src/lib/db/query.ts";
import {
  createTask, updateStory, reorderTask, deleteTask, deleteEpic, deleteSprint,
  carryOverSprint, getTasksByTeam, createEpic, createSprint, createProject,
  updateMemberRates, getEffectiveRates, ensureTeamRoot, ensureProjectRoot,
  getEpicActualSpend, getProject,
} from "../../src/lib/db/work.db.service.ts";
import {
  createTimeEntry, updateTimeEntry, deleteTimeEntry, getTimeEntries,
  upsertCapacity, getSprintAssignedHours, getUserSprintTasks,
  getStatusEvents, getProjectSpendSummary,
} from "../../src/lib/db/support.db.service.ts";

let orgId: string;
let teamId: string;
let userId: string;
let projectId: string;
let epicId: string;
let sprintId: string;

before(async () => {
  // Reuse an existing profile: profiles are FK-bound to auth.users, which we
  // cannot create over a plain SQL connection.
  const profile = await dbOne<{ id: string }>("SELECT id FROM profiles LIMIT 1");
  assert.ok(profile, "needs at least one profile in the database to run");
  userId = profile.id;

  const slug = `itest-${Date.now()}`;
  const org = await dbOne<{ id: string }>(
    "INSERT INTO organizations (name, slug, default_cost_rate, default_bill_rate, currency) VALUES ($1,$2,100,150,'USD') RETURNING id",
    ["Integration Test Org", slug],
  );
  orgId = org!.id;
  await dbQuery(
    "INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'org_admin')",
    [orgId, userId],
  );
  const team = await dbOne<{ id: string }>(
    "INSERT INTO teams (organization_id, name, slug) VALUES ($1,'Core','core') RETURNING id",
    [orgId],
  );
  teamId = team!.id;
  await dbQuery("INSERT INTO team_members (team_id, user_id, role) VALUES ($1,$2,'lead')", [teamId, userId]);

  const project = await createProject(orgId, {
    name: "Test Project", teamId, ownerId: userId, budgetTotal: 10000,
  });
  projectId = project.id;

  const epic = await createEpic(orgId, { teamId, title: "Test Epic", projectId });
  epicId = epic!.id;

  const sprint = await createSprint(orgId, {
    teamId, name: "S1", startDate: "2026-07-01", endDate: "2026-07-14",
  });
  sprintId = sprint!.id;
});

after(async () => {
  if (orgId) await dbQuery("DELETE FROM organizations WHERE id = $1", [orgId]);
  await getPool().end();
});

describe("backlog ordering", () => {
  test("new tasks land at the top of the backlog, in creation order", async () => {
    const a = await createTask(orgId, { title: "A", teamId, epicId, ownerId: userId });
    const b = await createTask(orgId, { title: "B", teamId, epicId, ownerId: userId });
    const c = await createTask(orgId, { title: "C", teamId, epicId, ownerId: userId });

    assert.ok(b.rank < a.rank, "later task ranks above earlier");
    assert.ok(c.rank < b.rank);

    const ordered = await getTasksByTeam(teamId);
    assert.deepEqual(ordered.map(t => t.title), ["C", "B", "A"]);
  });

  test("reorder places a task between its new neighbours with one write", async () => {
    const list = await getTasksByTeam(teamId); // C, B, A
    const [c, b, a] = list;

    // Drag C to the bottom: after A, no successor.
    const moved = await reorderTask(c!.id, orgId, a!.id, null);
    assert.ok(moved);
    assert.ok(moved.rank > a!.rank, "rank must exceed the task it now follows");

    const after = await getTasksByTeam(teamId);
    assert.deepEqual(after.map(t => t.title), ["B", "A", "C"]);

    // Drag it back between B and A.
    await reorderTask(c!.id, orgId, b!.id, a!.id);
    const final = await getTasksByTeam(teamId);
    assert.deepEqual(final.map(t => t.title), ["B", "C", "A"]);
  });

  test("an inverted drop position is rejected rather than silently corrupting order", async () => {
    const list = await getTasksByTeam(teamId);
    const [first, , third] = list;
    await assert.rejects(() => reorderTask(list[1]!.id, orgId, third!.id, first!.id));
  });

  test("reorder refuses a neighbour from another team", async () => {
    const other = await dbOne<{ id: string }>(
      "INSERT INTO teams (organization_id, name, slug) VALUES ($1,'Other','other') RETURNING id", [orgId],
    );
    const otherEpic = await createEpic(orgId, { teamId: other!.id, title: "E2" });
    const foreign = await createTask(orgId, {
      title: "Foreign", teamId: other!.id, epicId: otherEpic!.id, ownerId: userId,
    });
    const mine = (await getTasksByTeam(teamId))[0]!;
    await assert.rejects(() => reorderTask(mine.id, orgId, foreign.id, null));
  });
});

describe("sprint membership", () => {
  test("a task can be moved into a sprint and then back to the backlog", async () => {
    const task = (await getTasksByTeam(teamId))[0]!;

    const assigned = await updateStory(task.id, orgId, { sprintId }, userId);
    assert.equal(assigned!.sprintId, sprintId);

    // The regression this guards: sprint_id used COALESCE, so null meant
    // "no change" and a task could never leave a sprint.
    const cleared = await updateStory(task.id, orgId, { sprintId: null }, userId);
    assert.equal(cleared!.sprintId, null, "explicit null must clear the sprint");
  });

  test("sprint_items follows tasks.sprint_id in both directions", async () => {
    const task = (await getTasksByTeam(teamId))[0]!;

    await updateStory(task.id, orgId, { sprintId }, userId);
    const inSprint = await dbQuery(
      "SELECT 1 FROM sprint_items WHERE task_id = $1 AND sprint_id = $2", [task.id, sprintId],
    );
    assert.equal(inSprint.length, 1, "moving into a sprint must create the join row");

    await updateStory(task.id, orgId, { sprintId: null }, userId);
    const orphaned = await dbQuery("SELECT 1 FROM sprint_items WHERE task_id = $1", [task.id]);
    assert.equal(orphaned.length, 0, "leaving a sprint must remove the join row");
  });

  test("sprintId omitted leaves the existing sprint untouched", async () => {
    const task = (await getTasksByTeam(teamId))[0]!;
    await updateStory(task.id, orgId, { sprintId }, userId);
    const renamed = await updateStory(task.id, orgId, { title: "Renamed" }, userId);
    assert.equal(renamed!.sprintId, sprintId, "a partial update must not clear the sprint");
    await updateStory(task.id, orgId, { sprintId: null }, userId);
  });

  test("filtering by sprintId 'none' returns only backlog work", async () => {
    const task = (await getTasksByTeam(teamId))[0]!;
    await updateStory(task.id, orgId, { sprintId }, userId);

    const backlog = await getTasksByTeam(teamId, { sprintId: "none" });
    assert.equal(backlog.some(t => t.id === task.id), false);

    const inSprint = await getTasksByTeam(teamId, { sprintId });
    assert.equal(inSprint.some(t => t.id === task.id), true);
  });
});

describe("status history", () => {
  test("every status change appends an event", async () => {
    const task = await createTask(orgId, { title: "Tracked", teamId, epicId, ownerId: userId });

    await updateStory(task.id, orgId, { status: "in_progress" }, userId);
    await updateStory(task.id, orgId, { status: "done" }, userId);

    const events = (await getStatusEvents(orgId, { teamId }))
      .filter(e => e.task_id === task.id);

    assert.equal(events.length, 3, "creation + two transitions");
    assert.deepEqual(events.map(e => e.to_status), ["todo", "in_progress", "done"]);
    assert.equal(events[0]!.from_status, null);
    assert.equal(events[1]!.from_status, "todo");
    assert.equal(events[2]!.from_status, "in_progress");
  });

  test("a no-op status write does not append a duplicate event", async () => {
    const task = await createTask(orgId, { title: "Idempotent", teamId, epicId, ownerId: userId });
    await updateStory(task.id, orgId, { status: "todo" }, userId);

    const events = (await getStatusEvents(orgId, { teamId })).filter(e => e.task_id === task.id);
    assert.equal(events.length, 1, "status unchanged must not log a transition");
  });
});

describe("time tracking rolls up into cost", () => {
  test("rates resolve from the member, falling back to the org default", async () => {
    const inherited = await getEffectiveRates(orgId, userId);
    assert.equal(inherited.costRate, 100, "inherits org default when member rate is null");
    assert.equal(inherited.billRate, 150);

    await updateMemberRates(orgId, userId, { costRate: 80, billRate: 200 });
    const overridden = await getEffectiveRates(orgId, userId);
    assert.equal(overridden.costRate, 80);
    assert.equal(overridden.billRate, 200);
  });

  test("logging time updates the task and the project budget", async () => {
    const task = await createTask(orgId, { title: "Billable", teamId, epicId, ownerId: userId });

    const entry = await createTimeEntry(orgId, {
      userId, projectId, taskId: task.id, hours: 5, date: "2026-07-10", billable: true,
    });
    assert.equal(entry.costRate, 80, "rate is snapshotted onto the entry");

    const afterTask = await dbOne<{ actual_hours: string; actual_cost: string }>(
      "SELECT actual_hours, actual_cost FROM tasks WHERE id = $1", [task.id],
    );
    assert.equal(Number(afterTask!.actual_hours), 5);
    assert.equal(Number(afterTask!.actual_cost), 400, "5h x 80 = 400");

    const project = await getProject(projectId);
    assert.equal(project!.budgetSpent, 400, "project spend must reflect the ledger");
  });

  test("changing a rate does not rewrite the cost of hours already logged", async () => {
    const before = await getProject(projectId);
    await updateMemberRates(orgId, userId, { costRate: 999 });
    const after = await getProject(projectId);
    assert.equal(after!.budgetSpent, before!.budgetSpent, "historical cost is immutable");
    await updateMemberRates(orgId, userId, { costRate: 80 });
  });

  test("editing hours re-derives the roll-up", async () => {
    const { rows } = await getTimeEntries(orgId, { projectId });
    const entry = rows[0]!;

    await updateTimeEntry(entry.id, orgId, { hours: 10 });

    const task = await dbOne<{ actual_cost: string }>(
      "SELECT actual_cost FROM tasks WHERE id = $1", [entry.taskId],
    );
    assert.equal(Number(task!.actual_cost), 800);
    assert.equal((await getProject(projectId))!.budgetSpent, 800);
  });

  test("epic actual spend aggregates its tasks", async () => {
    assert.equal(await getEpicActualSpend(epicId), 800);
  });

  test("the spend summary reports cost and billable revenue separately", async () => {
    const summary = await getProjectSpendSummary(orgId);
    const row = summary.find(r => r.project_id === projectId)!;
    assert.equal(Number(row.hours), 10);
    assert.equal(Number(row.cost), 800, "10h x 80 cost");
    assert.equal(Number(row.billed), 2000, "10h x 200 bill rate");
  });

  test("deleting an entry rolls the spend back to zero", async () => {
    const { rows } = await getTimeEntries(orgId, { projectId });
    for (const r of rows) await deleteTimeEntry(r.id, orgId);

    assert.equal((await getProject(projectId))!.budgetSpent, 0);
    assert.equal(await getEpicActualSpend(epicId), 0);
  });

  test("hours outside the sane range are rejected by the database constraint", async () => {
    const task = (await getTasksByTeam(teamId))[0]!;
    await assert.rejects(() => createTimeEntry(orgId, {
      userId, projectId, taskId: task.id, hours: 25, date: "2026-07-10",
    }));
  });

  test("time cannot be logged against another organization's project", async () => {
    const foreign = await dbOne<{ id: string }>("SELECT id FROM projects WHERE organization_id <> $1 LIMIT 1", [orgId]);
    if (!foreign) return; // nothing to cross into in this database
    await assert.rejects(() => createTimeEntry(orgId, {
      userId, projectId: foreign.id, hours: 1, date: "2026-07-10",
    }));
  });
});

describe("capacity", () => {
  test("assigned hours derive from real sprint work, not a stored column", async () => {
    const task = await createTask(orgId, {
      title: "Sized", teamId, epicId, ownerId: userId, sprintId, points: 3,
    });

    const rows = await getSprintAssignedHours(orgId, sprintId, 6);
    const mine = rows.find(r => r.user_id === userId)!;
    assert.ok(Number(mine.assigned_hours) >= 18, "3 points x 6h counts toward load");

    const tasks = await getUserSprintTasks(orgId, userId, sprintId);
    assert.equal(tasks.some(t => t.id === task.id), true, "drill-down lists the real task");
  });

  test("available hours can be set and read back", async () => {
    const saved = await upsertCapacity(orgId, { userId, sprintId, hoursAvailable: 32 });
    assert.equal(saved.hoursAvailable, 32);

    const updated = await upsertCapacity(orgId, { userId, sprintId, hoursAvailable: 24 });
    assert.equal(updated.hoursAvailable, 24, "upsert overwrites rather than duplicating");
  });

  test("completed work stops counting against capacity", async () => {
    const before = await getSprintAssignedHours(orgId, sprintId, 6);
    const beforeHours = Number(before.find(r => r.user_id === userId)?.assigned_hours ?? 0);

    const inSprint = await getTasksByTeam(teamId, { sprintId });
    await updateStory(inSprint[0]!.id, orgId, { status: "done" }, userId);

    const after = await getSprintAssignedHours(orgId, sprintId, 6);
    const afterHours = Number(after.find(r => r.user_id === userId)?.assigned_hours ?? 0);
    assert.ok(afterHours < beforeHours, "done work must free capacity");
  });
});

describe("sprint lifecycle", () => {
  test("completing a sprint carries unfinished work to the backlog", async () => {
    const carry = await createTask(orgId, {
      title: "Unfinished", teamId, epicId, ownerId: userId, sprintId, status: "in_progress",
    });

    const moved = await carryOverSprint(sprintId, orgId, null);
    assert.equal(moved.some(t => t.id === carry.id), true);

    const reloaded = await dbOne<{ sprint_id: string | null; status: string }>(
      "SELECT sprint_id, status FROM tasks WHERE id = $1", [carry.id],
    );
    assert.equal(reloaded!.sprint_id, null, "unfinished work returns to the backlog");

    const sprint = await dbOne<{ status: string }>("SELECT status FROM sprints WHERE id = $1", [sprintId]);
    assert.equal(sprint!.status, "completed");

    const done = await dbQuery(
      "SELECT 1 FROM tasks WHERE sprint_id = $1 AND status = 'done'", [sprintId],
    );
    assert.ok(done.length >= 1, "finished work stays with the sprint it was completed in");
  });
});

describe("deletion", () => {
  test("deleting a task removes it and its history", async () => {
    const task = await createTask(orgId, { title: "Doomed", teamId, epicId, ownerId: userId });
    assert.equal(await deleteTask(task.id, orgId), true);

    const gone = await dbOne("SELECT 1 FROM tasks WHERE id = $1", [task.id]);
    assert.equal(gone, null);
    const events = await dbQuery("SELECT 1 FROM task_status_events WHERE task_id = $1", [task.id]);
    assert.equal(events.length, 0, "status events cascade with the task");
  });

  test("a task in another org cannot be deleted", async () => {
    const foreign = await dbOne<{ id: string }>("SELECT id FROM tasks WHERE organization_id <> $1 LIMIT 1", [orgId]);
    if (!foreign) return;
    assert.equal(await deleteTask(foreign.id, orgId), false);
    assert.ok(await dbOne("SELECT 1 FROM tasks WHERE id = $1", [foreign.id]), "foreign task survives");
  });

  test("an epic with tasks refuses to delete unless cascade is requested", async () => {
    const epic = await createEpic(orgId, { teamId, title: "Populated" });
    await createTask(orgId, { title: "Child", teamId, epicId: epic!.id, ownerId: userId });

    await assert.rejects(() => deleteEpic(epic!.id, orgId), /still has 1 task/);
    assert.equal(await deleteEpic(epic!.id, orgId, true), true);
  });

  test("deleting a sprint releases its tasks instead of destroying them", async () => {
    const sprint2 = await createSprint(orgId, {
      teamId, name: "S2", startDate: "2026-07-15", endDate: "2026-07-28",
    });
    const task = await createTask(orgId, {
      title: "Survivor", teamId, epicId, ownerId: userId, sprintId: sprint2!.id,
    });

    assert.equal(await deleteSprint(sprint2!.id, orgId), true);

    const survived = await dbOne<{ sprint_id: string | null }>(
      "SELECT sprint_id FROM tasks WHERE id = $1", [task.id],
    );
    assert.ok(survived, "task must outlive its sprint");
    assert.equal(survived!.sprint_id, null);
  });
});

describe("file roots", () => {
  test("team root is created once and reused", async () => {
    const first = await ensureTeamRoot(orgId, teamId, userId);
    const second = await ensureTeamRoot(orgId, teamId, userId);
    assert.equal(first, second, "must be idempotent, not create a second root");
    assert.match(first, /^[0-9a-f-]{36}$/, "must be a real uuid, not a synthetic string id");
  });

  test("project root is created once and reused", async () => {
    const first = await ensureProjectRoot(orgId, projectId, userId);
    const second = await ensureProjectRoot(orgId, projectId, userId);
    assert.equal(first, second);
    assert.match(first, /^[0-9a-f-]{36}$/);
  });

  test("concurrent first access does not create duplicate roots", async () => {
    const p2 = await createProject(orgId, { name: "Race", teamId, ownerId: userId });
    const ids = await Promise.all([
      ensureProjectRoot(orgId, p2.id, userId),
      ensureProjectRoot(orgId, p2.id, userId),
      ensureProjectRoot(orgId, p2.id, userId),
    ]);
    assert.equal(new Set(ids).size, 1, "unique index must collapse the race to one root");
  });
});

describe("tenant isolation", () => {
  test("cross-org owner assignment is rejected", async () => {
    const foreignProfile = await dbOne<{ id: string }>(
      `SELECT p.id FROM profiles p
       WHERE NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = p.id AND m.organization_id = $1)
       LIMIT 1`,
      [orgId],
    );
    if (!foreignProfile) return; // only one profile in this database
    await assert.rejects(() => createTask(orgId, {
      title: "Hijack", teamId, epicId, ownerId: foreignProfile.id,
    }), /not a member/);
  });

  test("updateStory returns null for a task in another org", async () => {
    const foreign = await dbOne<{ id: string }>("SELECT id FROM tasks WHERE organization_id <> $1 LIMIT 1", [orgId]);
    if (!foreign) return;
    assert.equal(await updateStory(foreign.id, orgId, { title: "Owned" }), null);
  });
});
