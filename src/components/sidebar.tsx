"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bot, LayoutDashboard, Receipt, LayoutGrid, BarChart3, Users, Settings,
  ChevronRight, Plus, Layers, Timer, CheckSquare, FolderOpen, FolderKanban,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useUser } from "./user-context";
import { ThemeSelector } from "@/components/theme-selector";
import { teamBasePath, TEAM_NAV_ITEMS } from "@/lib/team-utils";
import { canSeeNav, type Role } from "@/lib/permissions";

interface TeamRow { id: string; name: string; slug: string }

// Intentionally lean. Files lives inside each team (see TEAM_NAV_ITEMS), and
// Issues/Resourcing are deliberately kept out of the primary nav to keep the
// product as simple as possible — they remain reachable by direct URL.
const GLOBAL_LINKS = [
  { href: "/", label: "Agent", icon: Bot, key: "agent" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, key: "dashboard" },
  { href: "/portfolio", label: "Portfolio", icon: LayoutGrid, key: "portfolio" },
  { href: "/financials", label: "Financials", icon: Receipt, key: "financials" },
  { href: "/reports", label: "Reports", icon: BarChart3, key: "reports" },
] as const;

const TEAM_ICONS: Record<string, typeof Layers> = {
  projects: FolderKanban,
  epics: Layers,
  sprints: Timer,
  tasks: CheckSquare,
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

  return (
    <aside className="flex h-full w-[220px] shrink-0 flex-col border-r border-border/60 bg-[hsl(var(--sidebar-bg))]">
      <div className="flex h-11 items-center px-3">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-[10px] font-bold text-primary-foreground">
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
                  "flex items-center gap-2 rounded-md px-2 py-1 text-[13px] transition-colors",
                  (link.href === "/" ? pathname === "/" : pathname.startsWith(link.href))
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <link.icon size={15} className="shrink-0 opacity-70" />
                {link.label}
              </Link>
            </li>
          ))}
        </ul>

        <p className="mb-1 mt-4 px-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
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
                    "flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-[13px] transition-colors",
                    teamActive ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ChevronRight size={14} className={cn("shrink-0 transition-transform", open && "rotate-90")} />
                  <span className="truncate">{team.name}</span>
                </button>
                {open && (
                  <ul className="mt-0.5 space-y-0.5 border-l border-border/50 ml-3 pl-1">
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
                              "flex items-center gap-2 rounded-md py-1 pl-4 pr-2 text-[12px] transition-colors",
                              active
                                ? "font-medium text-foreground"
                                : "text-muted-foreground hover:text-foreground",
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
            onClick={async () => {
              const name = prompt("Team name");
              if (!name?.trim()) return;
              await fetch("/api/teams", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: name.trim() }),
              });
              const res = await fetch("/api/teams");
              const d = await res.json();
              setTeams(d.teams || []);
            }}
            className="mt-2 flex w-full items-center gap-2 rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:text-foreground"
          >
            <Plus size={13} /> Add team
          </button>
        )}

        <div className="mt-4 border-t border-border/50 pt-2">
          {user && canSeeNav(user.role as Role, "people") && (
            <Link
              href="/people"
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1 text-[13px]",
                pathname.startsWith("/people") ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Users size={15} className="opacity-70" /> People
            </Link>
          )}
          {user?.role === "admin" && (
            <Link
              href="/settings"
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1 text-[13px]",
                pathname.startsWith("/settings") ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Settings size={15} className="opacity-70" /> Settings
            </Link>
          )}
        </div>
      </nav>

      {user && (
        <div className="border-t border-border/50 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[12px] font-medium">{user.name}</p>
              <p className="truncate text-[10px] text-muted-foreground capitalize">{user.role}</p>
            </div>
            <ThemeSelector />
          </div>
        </div>
      )}
    </aside>
  );
}
