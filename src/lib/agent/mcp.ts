import type { McpServer, StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import { buildAgentTools } from "@/lib/agent/tools";
import type { CurrentUser } from "@/lib/types";

/**
 * Publishes the in-app agent's tools over MCP so external agents (Claude,
 * Cursor, ChatGPT...) can work in Pulse as the connected user.
 *
 * There is deliberately no second tool layer: each MCP tool is the agent tool
 * of the same name, built for this user, so it runs the same role and org
 * checks (`assertTeamWrite`, `isOrgAdmin`...) as the built-in agent. Adding a
 * tool to buildAgentTools adds it here.
 */

/** Tools that only make sense inside Pulse's own chat UI. */
const UI_ONLY = new Set(["render_chart"]);

/** Tools that remove data or reach other people; MCP clients ask the user before running these. */
const DESTRUCTIVE = new Set(["delete_task", "invite_member", "add_team_member", "update_workspace_settings"]);

/** Side-effect-free tools: names starting with list_/get_ plus these. */
const READ_ONLY = new Set(["my_work", "financial_summary"]);

/** The parts of an AI SDK tool this adapter uses. */
type AgentTool = {
  description?: string;
  inputSchema: unknown;
  execute?: (input: unknown, options: { toolCallId: string; messages: never[]; context: undefined }) => unknown;
};

/**
 * Registers every agent tool the user's role can reach on an MCP server.
 * @param {McpServer} server - Per-request MCP server
 * @param {CurrentUser} user - Connected user, resolved from the OAuth token
 */
export function registerAgentTools(server: McpServer, user: CurrentUser): void {
  const tools = buildAgentTools(user) as unknown as Record<string, AgentTool>;

  for (const [name, t] of Object.entries(tools)) {
    if (UI_ONLY.has(name) || !t.execute) continue;
    const execute = t.execute;
    const readOnly = name.startsWith("list_") || name.startsWith("get_") || READ_ONLY.has(name);

    server.registerTool(
      name,
      {
        description: t.description,
        // Agent tools use zod 4 object schemas, which are Standard Schemas with JSON Schema output.
        inputSchema: t.inputSchema as StandardSchemaWithJSON,
        annotations: {
          readOnlyHint: readOnly,
          destructiveHint: DESTRUCTIVE.has(name),
          openWorldHint: false,
        },
      },
      async (args: unknown) => {
        // Agent tools catch their own auth/validation errors and return { error } instead of throwing.
        const result = await execute(args, { toolCallId: crypto.randomUUID(), messages: [], context: undefined });
        const failed = typeof result === "object" && result !== null && "error" in result;
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result ?? null) }],
          isError: failed,
        };
      },
    );
  }
}

/**
 * Server-level instructions sent to the connecting agent.
 * @param {CurrentUser} user - Connected user
 * @returns {string} Instructions text
 */
export function mcpInstructions(user: CurrentUser): string {
  return [
    `Pulse is a project management workspace. You are acting as ${user.name} (${user.email}, role: ${user.role}) in the workspace "${user.tenantName}".`,
    "Every tool runs with this user's permissions. If a tool returns { error }, tell the user plainly; do not retry the same call to get around it.",
    "Use tools for every question about workspace data. Never invent tasks, people, sprints or numbers.",
    "Tasks are referenced by key (e.g. ENG-142). Teams by slug or name. 'me' means the connected user.",
  ].join("\n");
}
