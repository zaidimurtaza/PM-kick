"use client";

import { useUser } from "./user-context";
import { SearchBox } from "./search-box";
import { UserMenu } from "./user-menu";
import { CommandPalette } from "./command-palette";
import { NotificationsBell } from "./notifications-bell";

const ROLE_LABELS: Record<string, string> = {
  admin: "Org Admin",
  pm: "Team Lead",
  engineer: "Contributor",
  viewer: "Viewer",
};

/**
 * Top application bar with tenant, search, and user switcher
 */
export function TopBar() {
  const { user, loading } = useUser();

  return (
    <header className="relative z-10 flex h-14 shrink-0 items-center gap-4 border-b border-border bg-[hsl(var(--card-solid))] px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-[11px] font-bold text-primary-foreground"
        >
          {(user?.tenantName || "T").charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">
            {user?.tenantName || (loading ? "Loading..." : "Workspace")}
          </div>
          {user && (
            <div className="truncate text-[11px] text-muted-foreground">
              Viewing as {ROLE_LABELS[user.role] || user.role}
              {user.isPlatformAdmin && (
                <span className="ml-1.5 inline-flex rounded bg-violet-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-600 ring-1 ring-violet-500/20">
                  Admin
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <SearchBox />
      <NotificationsBell />
      <UserMenu />
      <CommandPalette />
    </header>
  );
}
