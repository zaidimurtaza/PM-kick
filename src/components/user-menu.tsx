"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, LogOut, Settings, Users } from "lucide-react";
import { useUser } from "./user-context";
import { cn } from "@/lib/utils";
import { FloatingPortal, useFloatingDismiss } from "./floating-panel";

const ROLE_LABELS: Record<string, string> = {
  admin: "Org Admin",
  pm: "Team Lead",
  engineer: "Contributor",
  viewer: "Viewer",
};

/**
 * Authenticated user menu — replaces demo mode switcher.
 */
export function UserMenu() {
  const { user, refresh } = useUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useFloatingDismiss(open, () => setOpen(false), ref, panelRef);

  async function signOut() {
    await fetch("/api/me", { method: "DELETE" });
    refresh();
    router.push("/login");
    router.refresh();
  }

  if (!user) return null;

  const initials = user.name.split(" ").map(n => n[0]).join("").slice(0, 2);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-sm transition-colors hover:bg-muted"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials}
        </span>
        <span className="hidden font-medium text-foreground sm:block">{user.name}</span>
        <ChevronDown size={14} className={cn("text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <FloatingPortal open={open} anchorRef={ref} panelRef={panelRef} width={224} align="right" zIndex={280}>
          <div className="w-56 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-lg">
          <div className="border-b border-border px-4 py-2.5">
            <div className="text-sm font-medium">{user.name}</div>
            <div className="text-xs text-muted-foreground">{user.email}</div>
            <div className="mt-1 text-[11px] capitalize text-muted-foreground">
              {ROLE_LABELS[user.role] || user.role}
            </div>
          </div>
          <Link href="/people" className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted" onClick={() => setOpen(false)}>
            <Users size={14} /> People & invites
          </Link>
          {user.role === "admin" && (
            <Link href="/settings" className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted" onClick={() => setOpen(false)}>
              <Settings size={14} /> Settings
            </Link>
          )}
          <button
            type="button"
            onClick={signOut}
            className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-muted"
          >
            <LogOut size={14} /> Sign out
          </button>
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}
