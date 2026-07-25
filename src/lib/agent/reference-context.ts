import {
  getEpic, getProject, getSprint, getStory, getTeam, getUser,
} from "@/lib/db/work.db.service";

/** A workspace record the user picked in the composer link menu. */
export interface TurnReference {
  kind: string;
  id: string;
  label: string;
  hint?: string;
}

/**
 * Loads each linked record from the database and returns prompt lines the
 * model can act on immediately — ids, team scope, and which tools to call.
 *
 * @param {string} orgId - Tenant id for scope checks
 * @param {TurnReference[]} references - Parsed link-menu picks for this turn
 * @returns {Promise<string[]>} One or more lines per reference
 */
export async function enrichReferenceContext(orgId: string, references: TurnReference[]): Promise<string[]> {
  const lines: string[] = [];

  for (const ref of references) {
    switch (ref.kind) {
      case "sprint": {
        const sprint = await getSprint(ref.id);
        if (!sprint || sprint.tenantId !== orgId) {
          lines.push(`- sprint "${ref.label}" (id: ${ref.id}) — not found or out of scope`);
          break;
        }
        lines.push(
          `- LINKED SPRINT: "${sprint.name}" | id: ${sprint.id} | team: ${sprint.team} | status: ${sprint.status} | ${sprint.startDate} → ${sprint.endDate}${sprint.goal ? ` | goal: ${sprint.goal}` : ""}`,
          `  Tool params: list_tasks(team="${sprint.team}", sprint="${sprint.id}"), update_sprint(sprintId="${sprint.id}"), create_task(..., sprint="${sprint.id}"). Treat "this sprint" / "it" / vague questions as about THIS sprint — call list_tasks first when they ask what is in it or what you can do with it.`,
        );
        break;
      }
      case "task": {
        const story = await getStory(ref.id);
        if (!story || story.tenantId !== orgId) {
          lines.push(`- task "${ref.label}" (id: ${ref.id}) — not found or out of scope`);
          break;
        }
        const team = await getTeam(story.teamId);
        lines.push(
          `- LINKED TASK: ${story.taskKey} "${story.title}" | id: ${story.id} | team: ${team?.name ?? story.teamId} | status: ${story.status.replace(/_/g, " ")}`,
          `  Tool params: use key ${story.taskKey} in update_task, link_tasks, watch_task, add_comment, attach_file_to_task, etc.`,
        );
        break;
      }
      case "epic": {
        const epic = await getEpic(ref.id);
        if (!epic || epic.tenantId !== orgId) {
          lines.push(`- epic "${ref.label}" (id: ${ref.id}) — not found or out of scope`);
          break;
        }
        lines.push(
          `- LINKED EPIC: "${epic.title}" | id: ${epic.id} | status: ${epic.status} | lane: ${epic.lane}`,
          `  Tool params: list_tasks(epicId="${epic.id}"), update_epic(epicId="${epic.id}"), create_task(..., epic="${epic.title}").`,
        );
        break;
      }
      case "project": {
        const project = await getProject(ref.id);
        if (!project || project.tenantId !== orgId) {
          lines.push(`- project "${ref.label}" (id: ${ref.id}) — not found or out of scope`);
          break;
        }
        lines.push(
          `- LINKED PROJECT: "${project.name}" | id: ${project.id} | status: ${project.status}`,
          `  Tool params: list_projects / update_project with this id; list epics and tasks in this project scope.`,
        );
        break;
      }
      case "team": {
        const team = await getTeam(ref.id);
        if (!team || team.organizationId !== orgId) {
          lines.push(`- team "${ref.label}" (id: ${ref.id}) — not found or out of scope`);
          break;
        }
        lines.push(
          `- LINKED TEAM: "${team.name}" (slug: ${team.slug}) | id: ${team.id}`,
          `  Tool params: pass team="${team.name}" or slug "${team.slug}" to list_tasks, list_sprints, create_task, etc.`,
        );
        break;
      }
      case "person": {
        const person = await getUser(ref.id);
        if (!person) {
          lines.push(`- person "${ref.label}" (id: ${ref.id}) — not found`);
          break;
        }
        lines.push(
          `- LINKED PERSON: ${person.name} <${person.email}> | id: ${person.id}`,
          `  Tool params: owner="${person.name}" on create_task / update_task; list_tasks or capacity queries filtered to this person when relevant.`,
        );
        break;
      }
      default:
        lines.push(`- ${ref.kind} "${ref.label}" — id: ${ref.id}`);
    }
  }

  return lines;
}
