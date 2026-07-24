import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { resolveAppRole, canAccess, canWriteWork, isOrgAdmin, PERMISSIONS } from "../src/lib/rbac.ts";

describe("resolveAppRole", () => {
  test("org admins outrank any team role", () => {
    assert.equal(resolveAppRole("org_admin", []), "admin");
    assert.equal(resolveAppRole("org_admin", ["viewer"]), "admin");
  });

  test("a team lead becomes pm, a contributor engineer", () => {
    assert.equal(resolveAppRole("member", ["lead"]), "pm");
    assert.equal(resolveAppRole("member", ["contributor"]), "engineer");
  });

  test("highest team role wins when someone holds several", () => {
    assert.equal(resolveAppRole("member", ["contributor", "lead"]), "pm");
    assert.equal(resolveAppRole("member", ["viewer", "contributor"]), "engineer");
  });

  test("no team membership means viewer, never an implicit write role", () => {
    assert.equal(resolveAppRole("member", []), "viewer");
    assert.equal(resolveAppRole("member", ["viewer"]), "viewer");
  });

  test("the role is workspace-wide, which is why routes must check team membership separately", () => {
    // Being lead of ONE team yields `pm` everywhere. Team-level confidentiality
    // therefore depends on assertTeamAccess, not on this value.
    assert.equal(resolveAppRole("member", ["lead"]), "pm");
  });
});

describe("canAccess", () => {
  test("financials is denied to engineers and viewers", () => {
    assert.equal(canAccess("admin", "financials"), true);
    assert.equal(canAccess("pm", "financials"), true);
    assert.equal(canAccess("engineer", "financials"), false);
    assert.equal(canAccess("viewer", "financials"), false);
  });

  test("settings is admin-only", () => {
    assert.equal(canAccess("admin", "settings"), true);
    assert.equal(canAccess("pm", "settings"), false);
    assert.equal(canAccess("engineer", "settings"), false);
    assert.equal(canAccess("viewer", "settings"), false);
  });

  test("a read_only grant still counts as access", () => {
    assert.equal(canAccess("viewer", "issues"), true);
    assert.equal(canAccess("viewer", "dashboard"), true);
  });

  test("every page key resolves for every role", () => {
    const roles = ["admin", "pm", "engineer", "viewer"] as const;
    for (const page of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
      for (const role of roles) {
        assert.equal(typeof canAccess(role, page), "boolean", `${page}/${role}`);
      }
    }
  });

  test("the agent is reachable by roles that financials denies", () => {
    // Which is exactly why the agent snapshot has to be role-filtered: an
    // unfiltered org snapshot would hand budgets to a viewer through the LLM.
    assert.equal(canAccess("viewer", "agent"), true);
    assert.equal(canAccess("engineer", "agent"), true);
    assert.equal(canAccess("viewer", "financials"), false);
  });
});

describe("write helpers", () => {
  test("viewers can never write work items", () => {
    assert.equal(canWriteWork("viewer"), false);
    assert.equal(canWriteWork("admin"), true);
    assert.equal(canWriteWork("pm"), true);
    assert.equal(canWriteWork("engineer"), true);
  });

  test("isOrgAdmin only accepts org_admin", () => {
    assert.equal(isOrgAdmin("org_admin"), true);
    assert.equal(isOrgAdmin("member"), false);
  });
});
