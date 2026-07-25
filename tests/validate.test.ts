import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ApiError, badRequest, readJson, parsePagination, optionalEnum, enumOrUndefined,
  requireEnum, requireString, optionalString, requireNumber, optionalNumber,
  requireUuid, optionalUuid, requireDate, rateLimit,
  teamRoleFor, assertTeamAccess, assertTeamWrite, assertTeamLead,
} from "../src/lib/validate.ts";

/** Asserts fn throws an ApiError with the given status. */
function throwsStatus(fn: () => unknown, status: number) {
  assert.throws(fn, (e: unknown) => e instanceof ApiError && e.status === status);
}

const UUID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

describe("readJson", () => {
  test("rejects malformed JSON as 400, not a 500", async () => {
    const req = new Request("http://x/", { method: "POST", body: "{not json" });
    await assert.rejects(() => readJson(req), (e: unknown) => e instanceof ApiError && e.status === 400);
  });

  test("rejects a JSON array — routes index body by key", async () => {
    const req = new Request("http://x/", { method: "POST", body: "[1,2]" });
    await assert.rejects(() => readJson(req), (e: unknown) => e instanceof ApiError && e.status === 400);
  });

  test("rejects a bare null body", async () => {
    const req = new Request("http://x/", { method: "POST", body: "null" });
    await assert.rejects(() => readJson(req), (e: unknown) => e instanceof ApiError && e.status === 400);
  });

  test("accepts an object", async () => {
    const req = new Request("http://x/", { method: "POST", body: JSON.stringify({ a: 1 }) });
    assert.deepEqual(await readJson(req), { a: 1 });
  });
});

describe("parsePagination", () => {
  test("defaults when absent", () => {
    assert.deepEqual(parsePagination(new URLSearchParams()), { page: 1, pageSize: 25, offset: 0 });
  });

  test("non-numeric pageSize does not reach SQL as NaN", () => {
    // The pre-fix code did parseInt("abc") and passed NaN straight into LIMIT.
    const { pageSize, offset } = parsePagination(new URLSearchParams("pageSize=abc&page=xyz"));
    assert.equal(Number.isFinite(pageSize), true);
    assert.equal(Number.isFinite(offset), true);
    assert.equal(pageSize, 25);
  });

  test("clamps pageSize to the ceiling", () => {
    assert.equal(parsePagination(new URLSearchParams("pageSize=100000")).pageSize, 100);
  });

  test("rejects page 0 and negatives", () => {
    assert.equal(parsePagination(new URLSearchParams("page=0")).page, 1);
    assert.equal(parsePagination(new URLSearchParams("page=-5")).page, 1);
  });

  test("computes offset from page and size", () => {
    assert.deepEqual(parsePagination(new URLSearchParams("page=3&pageSize=10")), {
      page: 3, pageSize: 10, offset: 20,
    });
  });

  test("truncates fractional input", () => {
    assert.equal(parsePagination(new URLSearchParams("page=2.9")).page, 2);
  });
});

describe("enums", () => {
  const allowed = ["backlog", "todo", "in_progress", "done"] as const;

  test("optionalEnum falls back on an unknown value", () => {
    assert.equal(optionalEnum("nope", allowed, "todo"), "todo");
    assert.equal(optionalEnum("done", allowed, "todo"), "done");
  });

  test("enumOrUndefined returns undefined rather than a wrong default", () => {
    assert.equal(enumOrUndefined("nope", allowed), undefined);
    assert.equal(enumOrUndefined("done", allowed), "done");
  });

  test("requireEnum rejects an unknown value before it reaches a CHECK constraint", () => {
    throwsStatus(() => requireEnum("DROP TABLE", allowed, "status"), 400);
    assert.equal(requireEnum("done", allowed, "status"), "done");
  });

  test("requireEnum rejects non-strings", () => {
    throwsStatus(() => requireEnum(1, allowed, "status"), 400);
    throwsStatus(() => requireEnum(null, allowed, "status"), 400);
  });
});

describe("strings", () => {
  test("requireString trims and rejects blank", () => {
    assert.equal(requireString("  hi  ", "title"), "hi");
    throwsStatus(() => requireString("   ", "title"), 400);
    throwsStatus(() => requireString(undefined, "title"), 400);
  });

  test("requireString enforces a length ceiling", () => {
    throwsStatus(() => requireString("x".repeat(501), "title"), 400);
    assert.equal(requireString("x".repeat(500), "title").length, 500);
  });

  test("optionalString passes through undefined but still bounds length", () => {
    assert.equal(optionalString(undefined, "body"), undefined);
    throwsStatus(() => optionalString("x".repeat(11), "body", 10), 400);
  });
});

describe("numbers", () => {
  test("rejects NaN and Infinity", () => {
    throwsStatus(() => requireNumber("abc", "hours", 0, 24), 400);
    throwsStatus(() => requireNumber(Infinity, "hours", 0, 24), 400);
    throwsStatus(() => requireNumber(NaN, "hours", 0, 24), 400);
  });

  test("enforces range", () => {
    throwsStatus(() => requireNumber(25, "hours", 0, 24), 400);
    throwsStatus(() => requireNumber(-1, "hours", 0, 24), 400);
    assert.equal(requireNumber(8, "hours", 0, 24), 8);
  });

  test("coerces numeric strings", () => {
    assert.equal(requireNumber("7.5", "hours", 0, 24), 7.5);
  });

  test("optionalNumber treats empty string as absent, but 0 as a real value", () => {
    assert.equal(optionalNumber("", "rate", 0, 100), undefined);
    assert.equal(optionalNumber(undefined, "rate", 0, 100), undefined);
    assert.equal(optionalNumber(0, "rate", 0, 100), 0);
  });
});

describe("uuid", () => {
  test("accepts a real uuid", () => {
    assert.equal(requireUuid(UUID, "id"), UUID);
  });

  test("rejects the synthetic ids that used to crash the files feature", () => {
    // "team-root-<uuid>" reached a uuid column and raised 22P02 as an opaque 500.
    throwsStatus(() => requireUuid(`team-root-${UUID}`, "id"), 400);
    throwsStatus(() => requireUuid("project-root-abc", "id"), 400);
  });

  test("rejects near-misses and non-strings", () => {
    throwsStatus(() => requireUuid(UUID.slice(0, -1), "id"), 400);
    throwsStatus(() => requireUuid(`${UUID} `, "id"), 400);
    throwsStatus(() => requireUuid(123, "id"), 400);
  });

  test("optionalUuid distinguishes absent from explicitly cleared", () => {
    assert.equal(optionalUuid(undefined, "sprintId"), undefined);
    assert.equal(optionalUuid(null, "sprintId"), null);
    assert.equal(optionalUuid("", "sprintId"), null);
    assert.equal(optionalUuid(UUID, "sprintId"), UUID);
  });
});

describe("requireDate", () => {
  test("accepts an ISO date", () => {
    assert.equal(requireDate("2026-07-24", "entryDate"), "2026-07-24");
  });

  test("rejects other formats and impossible dates", () => {
    throwsStatus(() => requireDate("24/07/2026", "entryDate"), 400);
    throwsStatus(() => requireDate("2026-7-4", "entryDate"), 400);
    throwsStatus(() => requireDate("2026-13-01", "entryDate"), 400);
    throwsStatus(() => requireDate(undefined, "entryDate"), 400);
  });
});

describe("team authorization", () => {
  const TEAM_A = "aaaaaaaa-4f89-11d3-9a0c-0305e82c3301";
  const TEAM_B = "bbbbbbbb-4f89-11d3-9a0c-0305e82c3301";

  const lead = {
    id: "u1", tenantId: "t1", name: "Lead", email: "l@x", role: "pm",
    orgRole: "member", team: "A", teamIds: [TEAM_A],
    teams: [{ id: TEAM_A, name: "A", slug: "a", role: "lead" }],
  } as unknown as Parameters<typeof teamRoleFor>[0];

  const viewer = {
    id: "u2", tenantId: "t1", name: "Viewer", email: "v@x", role: "engineer",
    orgRole: "member", team: "A", teamIds: [TEAM_A],
    teams: [{ id: TEAM_A, name: "A", slug: "a", role: "viewer" }],
  } as unknown as Parameters<typeof teamRoleFor>[0];

  const admin = {
    id: "u3", tenantId: "t1", name: "Admin", email: "a@x", role: "admin",
    orgRole: "org_admin", team: "", teamIds: [], teams: [],
  } as unknown as Parameters<typeof teamRoleFor>[0];

  test("a lead of team A may READ team B but not WRITE it", () => {
    // Workspace model: reads are org-wide, writes are team-scoped. The lead is
    // not a member of team B, so they read as a viewer and cannot mutate it —
    // which is what actually stops the cross-team escalation.
    assert.equal(teamRoleFor(lead, TEAM_A), "lead");
    assert.equal(teamRoleFor(lead, TEAM_B), null);
    assert.equal(assertTeamAccess(lead, TEAM_B), "viewer");   // read allowed
    throwsStatus(() => assertTeamWrite(lead, TEAM_B), 403);    // write denied
    assert.equal(assertTeamAccess(lead, TEAM_A), "lead");
  });

  test("org admins reach every team", () => {
    assert.equal(teamRoleFor(admin, TEAM_B), "lead");
    assert.equal(assertTeamAccess(admin, TEAM_B), "lead");
    assert.doesNotThrow(() => assertTeamLead(admin, TEAM_B));
  });

  test("a team viewer can read but not write", () => {
    assert.equal(assertTeamAccess(viewer, TEAM_A), "viewer");
    throwsStatus(() => assertTeamWrite(viewer, TEAM_A), 403);
  });

  test("assertTeamLead rejects a non-lead member", () => {
    throwsStatus(() => assertTeamLead(viewer, TEAM_A), 403);
    assert.doesNotThrow(() => assertTeamLead(lead, TEAM_A));
  });
});

describe("rateLimit", () => {
  test("allows up to the limit then throws 429", () => {
    const key = `test-${Math.random()}`;
    rateLimit(key, 3, 60_000);
    rateLimit(key, 3, 60_000);
    rateLimit(key, 3, 60_000);
    throwsStatus(() => rateLimit(key, 3, 60_000), 429);
  });

  test("separate keys have separate budgets", () => {
    const a = `test-a-${Math.random()}`;
    const b = `test-b-${Math.random()}`;
    rateLimit(a, 1, 60_000);
    assert.doesNotThrow(() => rateLimit(b, 1, 60_000));
    throwsStatus(() => rateLimit(a, 1, 60_000), 429);
  });

  test("window resets", async () => {
    const key = `test-w-${Math.random()}`;
    rateLimit(key, 1, 15);
    throwsStatus(() => rateLimit(key, 1, 15), 429);
    await new Promise(r => setTimeout(r, 25));
    assert.doesNotThrow(() => rateLimit(key, 1, 15));
  });
});

describe("ApiError shape", () => {
  test("carries status and message", () => {
    const e = badRequest("nope");
    assert.equal(e instanceof ApiError, true);
    assert.equal(e.status, 400);
    assert.equal(e.message, "nope");
  });
});
