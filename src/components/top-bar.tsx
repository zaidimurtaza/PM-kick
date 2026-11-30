"use client";

import { OrgSwitcher } from "./org-switcher";
import { SearchBox } from "./search-box";
import { UserMenu } from "./user-menu";
import { CommandPalette } from "./command-palette";
import { NotificationsBell } from "./notifications-bell";

/**
 * Top application bar with tenant, search, and user switcher
 */
export function TopBar() {
  return (
    <header className="relative z-10 flex h-14 shrink-0 items-center gap-4 border-b border-border bg-[hsl(var(--card-solid))] px-5">
      <OrgSwitcher />
      <SearchBox />
      <NotificationsBell />
      <UserMenu />
      <CommandPalette />
    </header>
  );
}
