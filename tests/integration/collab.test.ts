/**
 * Integration tests for the collaboration layer (migration 009): due dates,
 * checklists, watchers, notifications, @mentions and My Work — against a real
 * database, inside a throwaway org dropped in teardown.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { dbOne, dbQuery, getPool } from "../../src/lib/db/query.ts";
import { createTask, updateStory, createEpic } from "../../src/lib/db/work.db.service.ts";
import {
  getChecklist, addChecklistItem, updateChecklistItem, deleteChecklistItem,
  addWatcher, removeWatcher, getWatchers, isWatching,
  notify, getNotifications, getUnreadCount, markNotificationsRead,
  parseMentions, onComment, onTaskAssigned, getMyWork,
} from "../../src/lib/db/notify.db.service.ts";

let orgId: string, teamId: string, epicId: string, userId: string, otherId: string | null;

before(async () => {
  const profiles = await dbQuery<{ id: string; full_name: string }>("SELECT id, full_name FROM profiles LIMIT 2");
  assert.ok(profiles.length >= 1, "needs a profile");
  userId = profiles[0]!.id;
  otherId = profiles[1]?.id ?? null;

  const org = await dbOne<{ id: string }>(
    "INSERT INTO organizations (name, slug) VALUES ($1,$2) RETURNING id", ["Collab Test", `collab-${Date.now()}`],
  );
  orgId = org!.id;
  await dbQuery("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'org_admin')", [orgId, userId]);
  if (otherId) await dbQuery("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'member')", [orgId, otherId]);

  const team = await dbOne<{ id: string }>(
    "INSERT INTO teams (organization_id, name, slug, task_prefix) VALUES ($1,'Core','core','COR') RETURNING id", [orgId],
  );
  teamId = team!.id;
  await dbQuery("INSERT INTO team_members (team_id, user_id, role) VALUES ($1,$2,'lead')", [teamId, userId]);
  const epic = await createEpic(orgId, { teamId, title: "Collab Epic" });
  epicId = epic!.id;
});

after(async () => {
  if (orgId) await dbQuery("DELETE FROM organizations WHERE id = $1", [orgId]);
  await getPool().end();
});

describe("due dates", () => {
  test("set on create, changed and cleared on update", async () => {
    const t = await createTask(orgId, { title: "Due", teamId, epicId, ownerId: userId, dueDate: "2026-09-01" });
    assert.equal(t.dueDate, "2026-09-01");

    const moved = await updateStory(t.id, orgId, { dueDate: "2026-09-15" }, userId);
    assert.equal(moved!.dueDate, "2026-09-15");

    const cleared = await updateStory(t.id, orgId, { dueDate: null }, userId);
    assert.equal(cleared!.dueDate, null, "explicit null clears the due date");

    const untouched = await updateStory(t.id, orgId, { title: "Due renamed" }, userId);
    assert.equal(untouched!.dueDate, null, "a partial update leaves due date alone");
  });
});

describe("checklist", () => {
  test("add, toggle, list and delete", async () => {
    const t = await createTask(orgId, { title: "Checklist", teamId, epicId, ownerId: userId });
    const a = await addChecklistItem(orgId, t.id, "Design");
    const b = await addChecklistItem(orgId, t.id, "Build");
    assert.ok(b.position > a.position, "items keep insertion order");

    await updateChecklistItem(a.id, orgId, { done: true });
    const items = await getChecklist(orgId, t.id);
    assert.equal(items.find(i => i.id === a.id)!.done, true);
    assert.equal(items.length, 2);

    assert.equal(await deleteChecklistItem(b.id, orgId), true);
    assert.equal((await getChecklist(orgId, t.id)).length, 1);
  });
});

describe("watchers", () => {
  test("add, list, check and remove", async () => {
    const t = await createTask(orgId, { title: "Watched", teamId, epicId, ownerId: userId });
    await addWatcher(orgId, t.id, userId);
    await addWatcher(orgId, t.id, userId); // idempotent
    assert.equal((await getWatchers(orgId, t.id)).length, 1);
    assert.equal(await isWatching(orgId, t.id, userId), true);
    assert.equal(await removeWatcher(orgId, t.id, userId), true);
    assert.equal(await isWatching(orgId, t.id, userId), false);
  });
});

describe("notifications", () => {
  test("notify never notifies the actor themselves", async () => {
    const t = await createTask(orgId, { title: "Self", teamId, epicId, ownerId: userId });
    await notify(orgId, [userId], { actorId: userId, type: "commented", taskId: t.id, body: "x" });
    assert.equal(await getUnreadCount(orgId, userId), 0, "no self-notification");
  });

  test("a recipient gets an unread notification, then marks it read", async (t) => {
    if (!otherId) return t.skip("needs a second profile");
    const task = await createTask(orgId, { title: "Assign", teamId, epicId, ownerId: userId });
    await onTaskAssigned(orgId, task, otherId, userId);

    assert.equal(await getUnreadCount(orgId, otherId), 1);
    const list = await getNotifications(orgId, otherId, {});
    assert.equal(list[0]!.type, "assigned");
    assert.equal(list[0]!.taskKey, task.taskKey, "notification resolves the task key");
    assert.equal(list[0]!.readAt, null);

    await markNotificationsRead(orgId, otherId, [list[0]!.id]);
    assert.equal(await getUnreadCount(orgId, otherId), 0);

    // assignment also makes the assignee a watcher
    assert.equal(await isWatching(orgId, task.id, otherId), true);
  });

  test("mark-all-read clears everything", async (t) => {
    if (!otherId) return t.skip("needs a second profile");
    const task = await createTask(orgId, { title: "Bulk", teamId, epicId, ownerId: userId });
    await onTaskAssigned(orgId, task, otherId, userId);
    assert.ok(await getUnreadCount(orgId, otherId) >= 1);
    await markNotificationsRead(orgId, otherId);
    assert.equal(await getUnreadCount(orgId, otherId), 0);
  });
});

describe("mentions", () => {
  test("parseMentions extracts org members from the markdown token", async () => {
    const body = `hey @[Someone](user:${userId}) and a bogus @[X](user:00000000-0000-0000-0000-000000000000)`;
    const ids = await parseMentions(orgId, body);
    assert.deepEqual(ids, [userId], "only real org members resolve");
  });

  test("onComment notifies a mentioned user", async (t) => {
    if (!otherId) return t.skip("needs a second profile");
    const task = await createTask(orgId, { title: "Mention", teamId, epicId, ownerId: userId });
    await onComment(orgId, task, `look @[Them](user:${otherId})`, userId);
    const list = await getNotifications(orgId, otherId, { unreadOnly: true });
    assert.ok(list.some(n => n.type === "mentioned" && n.taskId === task.id));
  });
});

describe("my work", () => {
  test("lists my open assigned tasks, due-date first", async () => {
    const withDue = await createTask(orgId, { title: "Has due", teamId, epicId, ownerId: userId, dueDate: "2026-08-01" });
    await createTask(orgId, { title: "No due", teamId, epicId, ownerId: userId });
    const done = await createTask(orgId, { title: "Done", teamId, epicId, ownerId: userId });
    await updateStory(done.id, orgId, { status: "done" }, userId);

    const work = await getMyWork(orgId, userId);
    assert.ok(work.some(w => w.id === withDue.id), "includes my open task");
    assert.equal(work.some(w => w.id === done.id), false, "excludes done work");
    assert.equal(work[0]!.dueDate, "2026-08-01", "dated work sorts ahead of undated");
    assert.ok(work.every(w => w.teamSlug === "core"), "carries the team slug for links");
  });
});
