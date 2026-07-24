"use client";

import { useUser } from "./user-context";
import { SearchBox } from "./search-box";
import { UserMenu } from "./user-menu";
import { CommandPalette } from "./command-palette";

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
    <header className="relative z-10 flex h-14 shrink-0 items-center gap-4 border-b border-border bg-card/50 px-5 backdrop-blur-xl">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-violet-500/30 to-transparent" />
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ai-gradient-bg text-[11px] font-bold text-white shadow-[var(--glow-accent)]"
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
            </div>
          )}
        </div>
      </div>
      <SearchBox />
      <UserMenu />
      <CommandPalette />
    </header>
  );
}
