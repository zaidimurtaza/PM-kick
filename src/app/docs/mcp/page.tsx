import Link from "next/link";
import type { Metadata } from "next";
import { Plug, ShieldCheck, KeyRound, Building2, Unplug } from "lucide-react";
import { McpClientGuide, McpUrlBox } from "./client-guide";

export const metadata: Metadata = {
  title: "Connect your AI (MCP) — Pulse",
  description: "Connect Claude, ChatGPT, Cursor or any MCP client to Pulse. Sign in once with OAuth; your AI works with exactly the access your role has.",
};

/** What a connected AI can do, grouped like the agent's tools. */
const CAPABILITIES = [
  { group: "Work items", items: "List, create, update and delete tasks; checklists, links, comments, watchers, files" },
  { group: "Planning", items: "Projects, epics and sprints: create, update, plan into the current sprint" },
  { group: "Issues", items: "File and update issues with severity and status" },
  { group: "People", items: "Teams, members, capacity; invite and add members (admins and leads)" },
  { group: "Calendar", items: "Availability, suggested times, schedule and answer meetings (with Google Calendar connected)" },
  { group: "Reporting", items: "My work, notifications, financial summary (roles with financial access)" },
];

export default function McpDocsPage() {
  return (
    // The app shell locks body scrolling, so this standalone page owns its own scroll.
    <div className="h-screen overflow-y-auto bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-3">
          <Link href="/" className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[hsl(var(--amber))] text-[10px] font-bold text-[hsl(var(--amber-foreground))]">P</div>
            <span className="text-sm font-semibold tracking-tight">Pulse</span>
            <span className="text-sm text-muted-foreground">· Docs</span>
          </Link>
          <Link href="/home" className="text-sm font-medium text-accent hover:underline">Open the app →</Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-12">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <Plug size={14} className="text-[hsl(var(--amber))]" /> Connect your AI · MCP
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Use Pulse from the AI you already use</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
          Pulse is a remote <span className="font-medium text-foreground">MCP server</span>. Add it to Claude, ChatGPT, Cursor, VS Code
          or any MCP client, approve the connection once in your browser, and your AI can read and update your workspace:
          file tickets, plan sprints, move work, check capacity.
        </p>

        <section className="mt-8">
          <h2 className="text-sm font-semibold">Server URL</h2>
          <p className="mt-1 text-sm text-muted-foreground">The only thing any client needs.</p>
          <McpUrlBox />
        </section>

        <section className="mt-10">
          <h2 className="text-sm font-semibold">Set up your client</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            On first use your client opens a browser window. Sign in to Pulse and click <span className="font-medium text-foreground">Allow</span>.
          </p>
          <McpClientGuide />
        </section>

        <section className="mt-10 grid gap-4 sm:grid-cols-2">
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">Your role, nothing more</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">
              Every call runs as you and is checked against your role on the server, the same rules as the built-in agent.
              A viewer&apos;s AI can read but not change work. See <Link href="/docs/roles" className="text-accent hover:underline">roles &amp; permissions</Link>.
            </p>
          </div>
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><KeyRound size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">No API keys</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">
              Sign-in uses OAuth 2.1. Your password never reaches the AI client; it gets a short-lived token that
              refreshes on its own.
            </p>
          </div>
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><Building2 size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">Several workspaces?</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">
              The AI works in your first workspace. To pick another, add its slug to the URL:{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">/api/mcp?org=your-workspace</code>.
            </p>
          </div>
          <div className="card-surface p-5">
            <div className="flex items-center gap-2"><Unplug size={16} className="text-[hsl(var(--amber))]" /><h2 className="text-sm font-semibold">Safe by default</h2></div>
            <p className="mt-2 text-sm text-muted-foreground">
              Deleting work, inviting people and changing settings are marked destructive, so clients ask you before
              running them. Remove the server in your client to disconnect.
            </p>
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-sm font-semibold">What your AI can do</h2>
          <div className="mt-3 overflow-hidden rounded-xl border border-border">
            {CAPABILITIES.map(c => (
              <div key={c.group} className="grid gap-1 border-b border-border px-4 py-3 text-sm last:border-b-0 sm:grid-cols-[140px_1fr]">
                <span className="font-medium">{c.group}</span>
                <span className="text-muted-foreground">{c.items}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10 card-surface p-5">
          <h2 className="text-sm font-semibold">Try asking</h2>
          <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
            <li>“What&apos;s on my plate this week in Pulse?”</li>
            <li>“File a bug in Engineering: checkout button does nothing on Safari, high priority.”</li>
            <li>“Move ENG-142 to done and comment that it shipped.”</li>
            <li>“Who on the design team has capacity next sprint?”</li>
          </ul>
        </section>

        <footer className="mt-14 border-t border-border pt-6 text-xs text-muted-foreground">
          Pulse — connect your AI. <Link href="/home" className="text-accent hover:underline">Back to the app</Link>.
        </footer>
      </main>
    </div>
  );
}
