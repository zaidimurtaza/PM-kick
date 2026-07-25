/**
 * Validates every agent tool schema against the live providers.
 *
 * Run: `npm run agent:check`
 *
 * Providers compile tool JSON Schema server-side with validators stricter than
 * JavaScript's — Groq uses Go's RE2, which rejects lookahead in `pattern`. One
 * bad schema 400s EVERY request, including ones that would never call that
 * tool, so a single unusable field takes the whole agent down. Typecheck cannot
 * catch this; only the provider can.
 *
 * `toolChoice: "none"` makes the provider compile and validate all schemas
 * while calling nothing, so this never touches the database.
 */
import { APICallError, isStepCount, streamText } from "ai";
import { buildAgentTools } from "../src/lib/agent/tools.ts";
import { availableModels, resolveModel } from "../src/lib/agent/models.ts";
import type { CurrentUser } from "../src/lib/types.ts";

const user: CurrentUser = {
  id: "00000000-0000-0000-0000-000000000001",
  tenantId: "00000000-0000-0000-0000-000000000002",
  name: "Schema Check",
  email: "check@example.com",
  role: "admin",
  orgRole: "org_admin",
  team: "Engineering",
  tenantName: "Test Workspace",
  teamIds: [],
  teams: [],
};

const tools = buildAgentTools(user);
const toolCount = Object.keys(tools).length;
const models = availableModels();

if (models.length === 0) {
  console.log("No provider keys configured — nothing to check.");
  process.exit(0);
}

console.log(`Checking ${toolCount} tool schemas against ${models.length} model(s)...\n`);

let failures = 0;
for (const info of models) {
  const { model } = resolveModel(info.id);
  const result = streamText({
    model,
    prompt: "Reply with the single word OK.",
    tools,
    toolChoice: "none",
    stopWhen: isStepCount(1),
    onError: () => {},
  });

  let error: unknown = null;
  try {
    for await (const part of result.stream) {
      if (part.type === "error") error = part.error;
    }
  } catch (e) {
    error = e;
  }

  if (error) {
    failures++;
    const detail = APICallError.isInstance(error)
      ? `${error.statusCode} — ${(error.data as { error?: { message?: string } } | undefined)?.error?.message ?? error.message}`
      : String(error);
    console.log(`FAIL  ${info.id}\n      ${detail}\n`);
  } else {
    console.log(`OK    ${info.id} — all ${toolCount} schemas accepted`);
  }
}

console.log(failures === 0 ? "\nAll tool schemas are valid." : `\n${failures} model(s) rejected the tool schemas.`);
process.exit(failures > 0 ? 1 : 0);
