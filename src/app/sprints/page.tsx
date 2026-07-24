import Link from "next/link";
import { redirect } from "next/navigation";
import { getOptionalUser } from "@/lib/auth";
import { getTeams } from "@/lib/store";
import { teamBasePath } from "@/lib/team-utils";

/**
 * Legacy `/sprints` entry point. It used to hard-code `/teams/engineering/…`,
 * which 404s for every workspace that never happened to name a team
 * "engineering". Now it resolves the caller's own teams: straight through when
 * there is one, a picker when there are several.
 * @returns {Promise<JSX.Element>} Redirect or team picker
 */
export default async function SprintsEntryPage() {
  const user = await getOptionalUser();
  if (!user) redirect("/login");

  // Org admins may belong to no team while still administering all of them.
  const memberTeams = user.teams ?? [];
  const teams = memberTeams.length > 0
    ? memberTeams.map(t => ({ id: t.id, name: t.name, slug: t.slug }))
    : (await getTeams(user.tenantId)).map(t => ({ id: t.id, name: t.name, slug: t.slug }));

  if (teams.length === 1) redirect(`${teamBasePath(teams[0]!.slug)}/sprints`);

  if (teams.length === 0) {
    return (
      <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <h1 className="text-lg font-semibold text-foreground">No teams yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sprints belong to a team. Create one, or ask an admin to add you to a team, and it will show up here.
        </p>
        <Link
          href="/teams"
          className="mt-4 inline-block rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          Go to teams
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-6 py-12">
      <h1 className="text-lg font-semibold text-foreground">Which team&apos;s sprints?</h1>
      <p className="mt-1 text-sm text-muted-foreground">You work across {teams.length} teams — pick one.</p>
      <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
        {teams.map(t => (
          <li key={t.id}>
            <Link
              href={`${teamBasePath(t.slug)}/sprints`}
              className="block px-4 py-3 text-sm font-medium hover:bg-muted/50"
            >
              {t.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
