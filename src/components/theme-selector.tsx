"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "./theme-provider";

/**
 * Light / dark theme toggle for the sidebar footer.
 */
export function ThemeSelector() {
  const { theme, setTheme } = useTheme();

  return (
    <div
      className="flex shrink-0 rounded-lg border border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar-hover))] p-0.5"
      role="group"
      aria-label="Theme"
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        className={cn(
          "flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors",
          theme === "light"
            ? "bg-[hsl(var(--sidebar-active-bg))] text-[hsl(var(--sidebar-active-fg))] shadow-sm"
            : "text-[hsl(var(--sidebar-muted))] hover:text-[hsl(var(--sidebar-fg))]"
        )}
        aria-pressed={theme === "light"}
        title="Light mode"
      >
        <Sun size={12} />
        Light
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        className={cn(
          "flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition-colors",
          theme === "dark"
            ? "bg-[hsl(var(--sidebar-active-bg))] text-[hsl(var(--sidebar-active-fg))] shadow-sm"
            : "text-[hsl(var(--sidebar-muted))] hover:text-[hsl(var(--sidebar-fg))]"
        )}
        aria-pressed={theme === "dark"}
        title="Dark mode"
      >
        <Moon size={12} />
        Dark
      </button>
    </div>
  );
}
