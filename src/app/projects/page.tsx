import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getTeams } from "@/lib/store";

/**
 * Legacy /projects — redirects to the user's team projects list.
 */
export default async function ProjectsRedirectPage() {
  const user = await getCurrentUser();
  const teams = await getTeams(user.tenantId);
  const slug = user.team?.toLowerCase().replace(/\s+/g, "-")
    ?? teams[0]?.slug
    ?? "engineering";
  redirect(`/teams/${slug}/projects`);
}
