/**
 * Integration tests for the PM primitives added in migration 008 — task keys,
 * colour labels, task↔task links, and task↔file attachments — against a real
 * database. Runs inside a throwaway org that is dropped in teardown.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { dbOne, dbQuery, getPool } from "../../src/lib/db/query.ts";
import { createTask, updateStory, getStory, createEpic } from "../../src/lib/db/work.db.service.ts";
import {
  createLabel, updateLabel, deleteLabel, listLabels,
  createTaskLink, getTaskLinks, deleteTaskLink, resolveTaskRefs, resolveTaskRefsByIds,
  linkTaskFile, unlinkTaskFile, getTaskFiles, getTasksForFile,
} from "../../src/lib/db/pm.db.service.ts";

let orgId: string;
let teamId: string;
let teamPrefix: string;
let epicId: string;
let userId: string;

before(async () => {
  const profile = await dbOne<{ id: string }>("SELECT id FROM profiles LIMIT 1");
  assert.ok(profile, "needs a profile");
  userId = profile.id;

  const org = await dbOne<{ id: string }>(
    "INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id",
    ["PM Primitives Test", `pmtest-${Date.now()}`],
  );
  orgId = org!.id;
  await dbQuery("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1,$2,'org_admin')", [orgId, userId]);

  const team = await dbOne<{ id: string; task_prefix: string }>(
    // task_prefix is normally assigned by migration; set it explicitly for a fresh team.
    "INSERT INTO teams (organization_id, name, slug, task_prefix) VALUES ($1,'Core','core','COR') RETURNING id, task_prefix",
    [orgId],
  );
  teamId = team!.id;
  teamPrefix = team!.task_prefix;
  await dbQuery("INSERT INTO team_members (team_id, user_id, role) VALUES ($1,$2,'lead')", [teamId, userId]);

  const epic = await createEpic(orgId, { teamId, title: "Primitives Epic" });
  epicId = epic!.id;
});

after(async () => {
  if (orgId) await dbQuery("DELETE FROM organizations WHERE id = $1", [orgId]);
  await getPool().end();
});

describe("task keys", () => {
  test("createTeam assigns a unique task prefix automatically", async () => {
    const { createTeam } = await import("../../src/lib/db/work.db.service.ts");
    const team = await createTeam(orgId, "Design & Content", userId);
    const row = await dbOne<{ task_prefix: string }>(
      "SELECT task_prefix FROM teams WHERE id = $1",
      [team.id],
    );
    assert.ok(row?.task_prefix, "new teams must get a task prefix");
    assert.notEqual(row.task_prefix, "null");

    const epic = await createEpic(orgId, { teamId: team.id, title: "Design Epic" });
    const task = await createTask(orgId, { title: "Token work", teamId: team.id, epicId: epic!.id, ownerId: userId });
    assert.match(task.taskKey, new RegExp(`^${row.task_prefix}-\\d+$`));
    assert.ok(!task.taskKey.startsWith("null-"), "task keys must not use a null prefix");
  });

  test("keys are sequential per team and carry the team prefix", async () => {
    const a = await createTask(orgId, { title: "First", teamId, epicId, ownerId: userId });
    const b = await createTask(orgId, { title: "Second", teamId, epicId, ownerId: userId });
    assert.equal(a.taskKey, `${teamPrefix}-${a.taskNumber}`);
    assert.equal(b.taskNumber, a.taskNumber + 1, "counter advances by one");
    assert.match(a.taskKey, new RegExp(`^${teamPrefix}-\\d+$`));
  });

  test("a created task defaults to type feature and can be created as a bug", async () => {
    const feat = await createTask(orgId, { title: "Feat", teamId, epicId, ownerId: userId });
    assert.equal(feat.type, "feature");
    const bug = await createTask(orgId, { title: "Bug", teamId, epicId, ownerId: userId, type: "bug" });
    assert.equal(bug.type, "bug");
  });
});

describe("labels", () => {
  test("create, attach via updateStory, and read back on the task", async () => {
    const label = await createLabel(orgId, "backend", "blue");
    assert.equal(label.color, "blue");

    const task = await createTask(orgId, { title: "Labelled", teamId, epicId, ownerId: userId });
    await updateStory(task.id, orgId, { labelIds: [label.id] }, userId);

    const reread = await getStory(task.id);
    assert.equal(reread!.labels.length, 1);
    assert.equal(reread!.labels[0]!.name, "backend");
    assert.equal(reread!.labels[0]!.color, "blue");
  });

  test("label names are unique per org (case-insensitive upsert)", async () => {
    const a = await createLabel(orgId, "Urgent", "red");
    const b = await createLabel(orgId, "urgent", "amber");
    assert.equal(a.id, b.id, "same row reused");
  });

  test("recolour and usage count", async () => {
    const label = await createLabel(orgId, "perf", "green");
    const task = await createTask(orgId, { title: "Perf task", teamId, epicId, ownerId: userId });
    await updateStory(task.id, orgId, { labelIds: [label.id] }, userId);

    await updateLabel(label.id, orgId, { color: "orange" });
    const all = await listLabels(orgId);
    const found = all.find(l => l.id === label.id)!;
    assert.equal(found.color, "orange");
    assert.ok(found.usageCount >= 1, "usage count reflects the attached task");
  });

  test("deleting a label detaches it from tasks", async () => {
    const label = await createLabel(orgId, "temp", "pink");
    const task = await createTask(orgId, { title: "Temp labelled", teamId, epicId, ownerId: userId });
    await updateStory(task.id, orgId, { labelIds: [label.id] }, userId);

    assert.equal(await deleteLabel(label.id, orgId), true);
    const reread = await getStory(task.id);
    assert.equal(reread!.labels.length, 0, "label gone from the task");
  });

  test("attaching a label from another org is rejected", async () => {
    const other = await dbOne<{ id: string }>("SELECT id FROM labels WHERE organization_id <> $1 LIMIT 1", [orgId]);
    if (!other) return;
    const task = await createTask(orgId, { title: "Cross-org label", teamId, epicId, ownerId: userId });
    await assert.rejects(() => updateStory(task.id, orgId, { labelIds: [other.id] }, userId));
  });
});

describe("task keys resolve for reference chips", () => {
  test("resolveTaskRefs is case-insensitive and skips unknown keys", async () => {
    const task = await createTask(orgId, { title: "Referenced", teamId, epicId, ownerId: userId, type: "design" });
    const refs = await resolveTaskRefs(orgId, [task.taskKey.toLowerCase(), "ZZZ-9999"]);
    assert.equal(refs.length, 1);
    assert.equal(refs[0]!.taskKey, task.taskKey);
    assert.equal(refs[0]!.type, "design");
    assert.equal(refs[0]!.teamSlug, "core");
  });

  test("resolveTaskRefsByIds resolves pasted-URL ids", async () => {
    const task = await createTask(orgId, { title: "By id", teamId, epicId, ownerId: userId });
    const refs = await resolveTaskRefsByIds(orgId, [task.id]);
    assert.equal(refs[0]!.id, task.id);
  });

  test("resolution never crosses tenants", async () => {
    // A foreign task's global id must not resolve inside this org. (Keys are only
    // unique per org — two orgs can both have "COR-1" — so the real invariant is
    // the org-scoped id lookup, not the key string.)
    const foreign = await dbOne<{ id: string }>(
      "SELECT id FROM tasks WHERE organization_id <> $1 LIMIT 1", [orgId],
    );
    if (!foreign) return;
    const refs = await resolveTaskRefsByIds(orgId, [foreign.id]);
    assert.equal(refs.length, 0, "a task id from another org resolves to nothing here");
  });
});

describe("task links", () => {
  test("a blocks link shows outward on the source and inward on the target", async () => {
    const a = await createTask(orgId, { title: "Blocker", teamId, epicId, ownerId: userId });
    const b = await createTask(orgId, { title: "Blocked", teamId, epicId, ownerId: userId });

    await createTaskLink(orgId, a.id, b.id, "blocks", userId);

    const fromA = await getTaskLinks(a.id, orgId);
    assert.equal(fromA.length, 1);
    assert.equal(fromA[0]!.direction, "outward");
    assert.equal(fromA[0]!.task.id, b.id);

    const fromB = await getTaskLinks(b.id, orgId);
    assert.equal(fromB[0]!.direction, "inward", "target sees it as blocked-by");
    assert.equal(fromB[0]!.task.id, a.id);
  });

  test("a task cannot link to itself", async () => {
    const a = await createTask(orgId, { title: "Selfish", teamId, epicId, ownerId: userId });
    await assert.rejects(() => createTaskLink(orgId, a.id, a.id, "relates_to", userId));
  });

  test("duplicate links of the same type are rejected", async () => {
    const a = await createTask(orgId, { title: "L1", teamId, epicId, ownerId: userId });
    const b = await createTask(orgId, { title: "L2", teamId, epicId, ownerId: userId });
    await createTaskLink(orgId, a.id, b.id, "relates_to", userId);
    await assert.rejects(() => createTaskLink(orgId, a.id, b.id, "relates_to", userId));
  });

  test("links can be removed", async () => {
    const a = await createTask(orgId, { title: "R1", teamId, epicId, ownerId: userId });
    const b = await createTask(orgId, { title: "R2", teamId, epicId, ownerId: userId });
    const link = await createTaskLink(orgId, a.id, b.id, "duplicates", userId);
    assert.equal(await deleteTaskLink(link.linkId, orgId), true);
    assert.equal((await getTaskLinks(a.id, orgId)).length, 0);
  });
});

describe("task files", () => {
  test("attach an existing file, list from both sides, then detach", async () => {
    const task = await createTask(orgId, { title: "Has file", teamId, epicId, ownerId: userId });
    // A file_node is created by the files feature; make one directly for the test.
    const file = await dbOne<{ id: string }>(
      `INSERT INTO file_nodes (organization_id, team_id, parent_id, kind, name, mime_type, size_bytes, uploaded_by)
       VALUES ($1, $2, NULL, 'file', 'spec.pdf', 'application/pdf', 1024, $3) RETURNING id`,
      [orgId, teamId, userId],
    );

    const ref = await linkTaskFile(orgId, task.id, file!.id, userId);
    assert.equal(ref.name, "spec.pdf");

    const onTask = await getTaskFiles(task.id, orgId);
    assert.equal(onTask.length, 1);
    const onFile = await getTasksForFile(file!.id, orgId);
    assert.equal(onFile[0]!.id, task.id, "file lists the task it's attached to");

    assert.equal(await unlinkTaskFile(ref.id, orgId), true);
    assert.equal((await getTaskFiles(task.id, orgId)).length, 0);
  });

  test("attaching a file from another org is rejected", async () => {
    const task = await createTask(orgId, { title: "Cross file", teamId, epicId, ownerId: userId });
    const foreign = await dbOne<{ id: string }>("SELECT id FROM file_nodes WHERE organization_id <> $1 AND kind='file' LIMIT 1", [orgId]);
    if (!foreign) return;
    await assert.rejects(() => linkTaskFile(orgId, task.id, foreign.id, userId));
  });
});
