"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bot, LayoutDashboard, Receipt, LayoutGrid, BarChart3, Users, Settings,
  ChevronRight, Plus, Layers, Timer, CheckSquare, FolderOpen, FolderKanban, Inbox, Shield, CalendarDays,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useUser } from "./user-context";
import { ThemeSelector } from "@/components/theme-selector";
import { PromptDialog } from "@/components/app-dialogs";
import { teamBasePath, TEAM_NAV_ITEMS } from "@/lib/team-utils";
import { canSeeNav, type Role } from "@/lib/permissions";

interface TeamRow { id: string; name: string; slug: string }

// Intentionally lean. Files lives inside each team (see TEAM_NAV_ITEMS), and
// Issues/Resourcing are deliberately kept out of the primary nav to keep the
// product as simple as possible — they remain reachable by direct URL.
const GLOBAL_LINKS = [
  { href: "/", label: "Agent", icon: Bot, key: "agent" },
  { href: "/my-work", label: "My Work", icon: Inbox, key: "my-work" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, key: "calendar" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, key: "dashboard" },
  { href: "/portfolio", label: "Portfolio", icon: LayoutGrid, key: "portfolio" },
  { href: "/financials", label: "Financials", icon: Receipt, key: "financials" },
  { href: "/reports", label: "Reports", icon: BarChart3, key: "reports" },
] as const;

const SIDEBAR_LINK =
  "flex items-center gap-2 rounded-md px-2 py-1 text-[13px] transition-colors hover:bg-[hsl(var(--sidebar-hover))]";
const SIDEBAR_LINK_ACTIVE =
  "bg-[hsl(var(--sidebar-active-bg))] font-medium text-[hsl(var(--sidebar-active-text))] shadow-sm";
const SIDEBAR_LINK_IDLE =
  "text-[hsl(var(--sidebar-muted))] hover:text-[hsl(var(--sidebar-fg))]";

const TEAM_ICONS: Record<string, typeof Layers> = {
  projects: FolderKanban,
  epics: Layers,
  sprints: Timer,
  tasks: CheckSquare,
  calendar: CalendarDays,
  files: FolderOpen,
};

/**
 * Linear-style minimal sidebar with expandable team tree.
 */
export function Sidebar() {
  const pathname = usePathname();
  const { user } = useUser();
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [creatingTeam, setCreatingTeam] = useState(false);

  useEffect(() => {
    fetch("/api/teams")
      .then(r => r.ok ? r.json() : { teams: [] })
      .then(d => {
        setTeams(d.teams || []);
        const init: Record<string, boolean> = {};
        for (const t of d.teams || []) init[t.slug] = pathname.includes(`/teams/${t.slug}`);
        if (user?.team) {
          const slug = user.team.toLowerCase();
          init[slug] = true;
        }
        setExpanded(init);
      })
      .catch(() => {});
  }, [pathname, user?.team]);

  const isAdmin = user?.role === "admin" || user?.role === "pm";

  async function createTeam() {
    const name = teamName.trim();
    if (!name || creatingTeam) return;
    setCreatingTeam(true);
    await fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const res = await fetch("/api/teams");
    const d = await res.json();
    setTeams(d.teams || []);
    setCreatingTeam(false);
    setTeamName("");
    setTeamDialogOpen(false);
  }

  return (
    <aside className="flex h-full w-[220px] shrink-0 flex-col bg-[hsl(var(--sidebar-bg))] text-[hsl(var(--sidebar-fg))]">
      <div className="flex h-11 items-center px-3">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[hsl(var(--amber))] text-[10px] font-bold text-[hsl(var(--amber-foreground))]">
          P
        </div>
        <span className="ml-2 text-[13px] font-semibold tracking-tight">Pulse</span>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pb-2">
        <ul className="space-y-0.5">
          {GLOBAL_LINKS.filter(l => user && canSeeNav(user.role as Role, l.key)).map(link => (
            <li key={link.href}>
              <Link
                href={link.href}
                className={cn(
                  SIDEBAR_LINK,
                  (link.href === "/" ? pathname === "/" : pathname.startsWith(link.href))
                    ? SIDEBAR_LINK_ACTIVE
                    : SIDEBAR_LINK_IDLE,
                )}
              >
                <link.icon size={15} className="shrink-0 opacity-70" />
                {link.label}
              </Link>
            </li>
          ))}
        </ul>

        <p className="mb-1 mt-4 px-2 font-mono-ui text-[10px] font-semibold uppercase tracking-[0.12em] text-[hsl(var(--sidebar-section))]">
          Teams
        </p>
        <ul className="space-y-0.5">
          {teams.map(team => {
            const open = expanded[team.slug] ?? false;
            const teamActive = pathname.startsWith(teamBasePath(team.slug));
            return (
              <li key={team.id}>
                <button
                  type="button"
                  onClick={() => setExpanded(e => ({ ...e, [team.slug]: !open }))}
                  className={cn(
                    "flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-[13px] transition-colors hover:bg-[hsl(var(--sidebar-hover))]",
                    teamActive ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE,
                  )}
                >
                  <ChevronRight size={14} className={cn("shrink-0 transition-transform", open && "rotate-90")} />
                  <span className="truncate">{team.name}</span>
                </button>
                {open && (
                  <ul className="mt-0.5 space-y-0.5 border-l border-[hsl(var(--sidebar-border))] ml-3 pl-1">
                    {TEAM_NAV_ITEMS.filter(item => user && canSeeNav(user.role as Role, item.navKey)).map(item => {
                      const href = `${teamBasePath(team.slug)}/${item.path}`;
                      const Icon = TEAM_ICONS[item.path];
                      const active = pathname.startsWith(href)
                        || (item.path === "projects" && pathname.startsWith("/projects/"));
                      return (
                        <li key={item.key}>
                          <Link
                            href={href}
                            className={cn(
                              "flex items-center gap-2 rounded-md py-1 pl-4 pr-2 text-[12px] transition-colors hover:bg-[hsl(var(--sidebar-hover))]",
                              active ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE,
                            )}
                          >
                            <Icon size={13} className="shrink-0 opacity-60" />
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>

        {isAdmin && (
          <button
            type="button"
            onClick={() => { setTeamName(""); setTeamDialogOpen(true); }}
            className="mt-2 flex w-full items-center gap-2 rounded-md px-2 py-1 text-[12px] text-[hsl(var(--sidebar-muted))] transition-colors hover:bg-[hsl(var(--sidebar-hover))] hover:text-[hsl(var(--sidebar-fg))]"
          >
            <Plus size={13} /> Add team
          </button>
        )}

        <div className="mt-4 border-t border-[hsl(var(--sidebar-border))] pt-2">
          {user?.isPlatformAdmin && (
            <Link
              href="/admin"
              className={cn(
                SIDEBAR_LINK,
                pathname.startsWith("/admin") ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE,
              )}
            >
              <Shield size={15} className="opacity-70" />
              <span className="flex-1">Platform Admin</span>
              <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-600 ring-1 ring-violet-500/25">
                Admin
              </span>
            </Link>
          )}
          {user && canSeeNav(user.role as Role, "people") && (
            <Link
              href="/people"
              className={cn(
                SIDEBAR_LINK,
                pathname.startsWith("/people") ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE,
              )}
            >
              <Users size={15} className="opacity-70" /> People
            </Link>
          )}
          {user?.role === "admin" && (
            <Link
              href="/settings"
              className={cn(
                SIDEBAR_LINK,
                pathname.startsWith("/settings") ? SIDEBAR_LINK_ACTIVE : SIDEBAR_LINK_IDLE,
              )}
            >
              <Settings size={15} className="opacity-70" /> Settings
            </Link>
          )}
        </div>
      </nav>

      {user && (
        <div className="bg-[hsl(var(--sidebar-footer-bg))] px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium text-[hsl(var(--sidebar-fg))]">{user.name}</p>
              <p className="truncate text-[10px] capitalize text-[hsl(var(--sidebar-muted))]">{user.role}</p>
            </div>
            <ThemeSelector />
          </div>
        </div>
      )}
      <PromptDialog
        open={teamDialogOpen}
        onClose={() => { if (!creatingTeam) setTeamDialogOpen(false); }}
        title="Add team"
        description="Create a new team workspace for projects and tasks."
        label="Team name"
        value={teamName}
        onChange={setTeamName}
        placeholder="e.g. Engineering"
        submitLabel="Create team"
        onSubmit={createTeam}
        submitting={creatingTeam}
      />
    </aside>
  );
}
