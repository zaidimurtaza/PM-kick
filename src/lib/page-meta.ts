/**
 * Page-level UX copy: what each screen is for and how to use it.
 * Pattern borrowed from Linear (contextual headers) and Jira (filter labels + issue keys).
 */

export interface PageMeta {
  title: string;
  subtitle: string;
  guide: string;
  steps: string[];
  hint?: string;
}

export const PAGE_META: Record<string, PageMeta> = {
  agent: {
    title: "Agent",
    subtitle: "Ask questions or run actions in plain English",
    guide: "Your AI copilot. It reads and writes real workspace data through tools — creating teams, epics, sprints and tasks, moving work, inviting people — always with your own permissions.",
    steps: [
      "Ask (“who's over capacity?”) or instruct (“create a sprint for Engineering”)",
      "Watch each step: every read and write appears as it happens — click one to see its data",
      "Ask for a chart when a picture is clearer; switch models and track token use up top",
    ],
    hint: "The agent acts as you — it can only do what your role allows",
  },
  "my-work": {
    title: "My Work",
    subtitle: "Everything assigned to you, due-date first",
    guide: "Your personal queue across every team. Open tasks assigned to you, grouped by when they're due so the most urgent work is on top.",
    steps: [
      "Overdue and Today need attention first",
      "Each row shows status, type, priority, and points",
      "Click any task to open it in its team",
    ],
    hint: "Assigned to you and not yet done · newest work appears as it's assigned",
  },
  calendar: {
    title: "Calendar",
    subtitle: "Your schedule and team availability",
    guide: "Connect Google Calendar to see your events alongside the team. Schedule meetings, invite teammates, and respond Accept / Decline like Google Calendar.",
    steps: [
      "Connect Google Calendar from the banner or Settings",
      "Filter: My events, All, or specific team members",
      "Click a time slot or Create to schedule a meeting with Google Meet",
    ],
    hint: "Each team also has its own Calendar under Teams in the sidebar",
  },
  dashboard: {
    title: "Dashboard",
    subtitle: "Overview across teams and projects",
    guide: "Teams do the work (Epic → Sprint → Task). Projects are initiatives you track for budget, timeline, and health.",
    steps: [
      "Open a team’s Tasks board for daily work",
      "Use Projects to register initiatives and open detail",
      "Portfolio and Financials are rollup views on the same projects",
    ],
  },
  portfolio: {
    title: "Portfolio",
    subtitle: "Executive health view — same projects as Projects",
    guide: "Every card is a project from the Projects list. Use this for green/amber/red status at a glance; use Projects to create or edit initiatives.",
    steps: [
      "Green = on track, amber = at risk, red = blocked",
      "Filter by health or owner",
      "Click a card for quick details, or open full project",
    ],
    hint: "Browse by team → Teams → [team] → Projects",
  },
  projects: {
    title: "Projects",
    subtitle: "Team initiatives — budget, timeline, health",
    guide: "Projects live under each team in the sidebar (Teams → Engineering → Projects). Pick the team first, then create or open projects there.",
    steps: [
      "Expand your team under Teams in the sidebar",
      "Open Projects → + New project",
      "Epics, Sprints, Tasks are sibling links under the same team",
    ],
    hint: "Cross-team health rollup → Portfolio · Spend → Financials",
  },
  sprints: {
    title: "Sprint board",
    subtitle: "Kanban for the current engineering sprint",
    guide: "Drag cards between columns to update status. Red dot = open blocker linked to that story.",
    steps: [
      "Select a sprint from the dropdown (current or past)",
      "Drag cards: To do → In progress → Done",
      "Click a card title to open the full story",
    ],
    hint: "Drag cards to change status · Click title to open story",
  },
  issues: {
    title: "Issues",
    subtitle: "Bugs, blockers, requests, and complaints in one place",
    guide: "One tracker for the whole company. Type controls which fields appear — eng sees severity, GTM sees customer name.",
    steps: [
      "Filter by type, severity, or status using labeled filters",
      "My issues — only items assigned to you",
      "By severity — grouped view for triage meetings",
      "Click an issue row to open; expand chevron for quick comments",
    ],
    hint: "Click any issue to open full detail",
  },
  resourcing: {
    title: "Resourcing",
    subtitle: "Who has capacity — and who is overloaded",
    guide: "Grid of team members vs sprints. Green = room, amber = near limit, red = over-allocated.",
    steps: [
      "Each cell shows assigned hours vs available hours",
      "Click a cell to see what's filling that person's sprint",
      "Click a name to open their full profile and assignments",
    ],
    hint: "Click a team member name for their full workload",
  },
  financials: {
    title: "Financials",
    subtitle: "Company-wide budget vs actual",
    guide: "Each row is a project from Projects. Spend is driven by logged time: every time entry is costed at the member's rate and added to that project's spend. Epic budgets under Teams are planning figures only — they do not roll up here.",
    steps: [
      "Top cards compare budget vs spent per project",
      "Click a project name to open its detail page",
      "Time entries show hours logged by person and project — they are what moves spend",
    ],
    hint: "Register new initiatives → Teams → [team] → Projects",
  },
  reports: {
    title: "Reports",
    subtitle: "Sprint metrics and portfolio health",
    guide: "Four charts computed from live sprint and issue data. Health strip at top links to portfolio.",
    steps: [
      "Health cards — click to filter portfolio by status",
      "Velocity — story points completed per sprint",
      "Burndown — current sprint remaining work",
      "CFD & cycle time — flow and delivery speed",
    ],
  },
  people: {
    title: "People",
    subtitle: "Org-wide roster",
    guide: "Everyone in the workspace — not scoped to a single team.",
    steps: [
      "See role and team assignment",
      "Check current load and open tasks",
      "Click a person for assignments",
    ],
  },
  files: {
    title: "Files",
    subtitle: "Project folders for specs, decks, video, and docs",
    guide: "Every project has its own folder tree. Upload media, create subfolders, and preview files without leaving Pulse.",
    steps: [
      "Pick a project in the left sidebar — each project is a root folder",
      "Create subfolders (Specs, Design, Meetings…) or upload directly",
      "Click a file to preview · double-click folders to open",
    ],
    hint: "Drag and drop files onto the main panel to upload",
  },
  notifications: {
    title: "Email notifications",
    subtitle: "Choose what reaches your inbox",
    guide: "These settings are yours alone — every member picks their own. Everything still appears in the notifications bell; this only controls email.",
    steps: [
      "Instant — its own email within a minute",
      "Daily — rolled into your morning digest instead of arriving one by one",
      "Off — in-app only",
    ],
    hint: "Send yourself a sample to see exactly how each email looks",
  },
  settings: {
    title: "Settings",
    subtitle: "Tenant, users, and integrations (admin only)",
    guide: "Manage workspace config. Click a user's role badge to change their organization role.",
    steps: [
      "Workspace — name and plan",
      "Users — click role to edit (admin or member); team-level roles are set per team",
      "Integrations — not built yet; nothing syncs to Jira, Linear or GitHub",
    ],
  },
};

export const TAB_DESCRIPTIONS: Record<string, Record<string, string>> = {
  projects: {
    list: "All projects in a sortable table. Click any row to open project details, epics, and budget.",
    timeline: "Gantt-style schedule showing start → target dates and dependency lines between projects.",
    backlog: "Every story ranked by priority. Scroll to load more. Click a story to open it.",
  },
};

export const NAV_SECTIONS = [
  {
    label: "Start",
    items: ["agent"],
  },
  {
    label: "Plan",
    items: ["portfolio", "projects", "files"],
  },
  {
    label: "Build",
    items: ["sprints", "issues"],
  },
  {
    label: "Operate",
    items: ["resourcing", "financials", "reports"],
  },
  {
    label: "People",
    items: ["team"],
  },
] as const;

/** One-line orientation on detail screens */
export const DETAIL_HINTS: Record<string, string> = {
  project: "This project belongs to one team. Use the buttons above to open that team’s tasks board, or manage epics under Teams in the sidebar.",
  issue: "Status and owner drive triage. Link to a project or story so eng and GTM see the same record.",
  story: "Stories live on the sprint board and in project backlog. Points and priority affect sprint planning.",
  team: "Capacity is hours assigned vs available this sprint. Click any assignment to open the underlying record.",
};

export const NAV_ITEM_META: Record<string, { label: string; description: string }> = {
  agent: { label: "Agent", description: "AI assistant" },
  portfolio: { label: "Portfolio", description: "Project health" },
  projects: { label: "Projects", description: "Initiatives · budget · timeline" },
  files: { label: "Files", description: "Project media" },
  sprints: { label: "Sprint board", description: "Kanban" },
  issues: { label: "Issues", description: "Bugs & requests" },
  resourcing: { label: "Resourcing", description: "Capacity" },
  financials: { label: "Financials", description: "Budget" },
  reports: { label: "Reports", description: "Metrics" },
  team: { label: "Team", description: "Roster" },
  settings: { label: "Settings", description: "Admin" },
};

/** Maps any route (including detail pages) to the parent sidebar nav key */
export function resolveNavKey(pathname: string): string | null {
  if (pathname === "/home") return "agent";
  if (pathname.startsWith("/dashboard")) return "dashboard";
  if (pathname.startsWith("/teams")) return "teams";
  if (pathname.startsWith("/files")) return "files";
  if (pathname.startsWith("/portfolio")) return "portfolio";
  if (pathname.startsWith("/projects") || pathname.startsWith("/stories")) return "teams";
  if (pathname.startsWith("/sprints")) return "sprints";
  if (pathname.startsWith("/issues")) return "issues";
  if (pathname.startsWith("/resourcing")) return "resourcing";
  if (pathname.startsWith("/financials")) return "financials";
  if (pathname.startsWith("/reports")) return "reports";
  if (pathname.startsWith("/people") || pathname.startsWith("/team")) return "people";
  if (pathname.startsWith("/settings")) return "settings";
  return null;
}

export interface GlossaryTerm {
  term: string;
  meaning: string;
  pmUses: string;
}

/** Plain-language definitions for PM onboarding */
export const PM_GLOSSARY: GlossaryTerm[] = [
  {
    term: "Tenant (org / workspace)",
    meaning: "Your company's isolated workspace. All projects, people, and data belong to one tenant — other companies never see your data.",
    pmUses: "Admin creates the org in Settings, invites users, picks a plan. You switch tenants from the top bar when testing multi-company setups.",
  },
  {
    term: "Portfolio",
    meaning: "The executive view of all active projects — health, owner, target date, progress.",
    pmUses: "Monday stand-up with leadership. Filter by at-risk (amber) or blocked (red) and drill into the project drawer.",
  },
  {
    term: "Project",
    meaning: "A body of work with a start date, target date, budget, and owner. Contains epics and stories.",
    pmUses: "One project per major initiative (e.g. “Q3 checkout redesign”). Track health here; open backlog to prioritize stories.",
  },
  {
    term: "Epic",
    meaning: "A large chunk of work inside a project, grouped on a roadmap lane: now · next · later.",
    pmUses: "Communicate roadmap sequencing to stakeholders. Epics contain many stories; progress rolls up to project %.",
  },
  {
    term: "Story",
    meaning: "A single deliverable unit of work — has title, points (size), priority rank, owner, and status.",
    pmUses: "Write clear titles; set priority in backlog; assign owner before sprint planning. Comment on stories to clarify acceptance criteria.",
  },
  {
    term: "Story points",
    meaning: "Relative size estimate (not hours). A 5-point story is roughly twice a 3-point story.",
    pmUses: "Feeds velocity charts and capacity planning. PM and eng agree on points during refinement.",
  },
  {
    term: "Sprint",
    meaning: "A fixed time box (usually 2 weeks) where the team commits to a set of stories.",
    pmUses: "Select sprint on the board; drag cards to update status. Past sprints power velocity reports.",
  },
  {
    term: "Sprint board",
    meaning: "Kanban columns: To do → In progress → Done. Each card is a story in the current sprint.",
    pmUses: "Daily eng sync. Red blocker flag means an open Issue is linked — resolve in Issues page.",
  },
  {
    term: "Issue",
    meaning: "Something wrong or blocking delivery: bug, request, complaint, or blocker. Separate from stories.",
    pmUses: "File blockers with project/story links. Triage bugs by severity. GTM files complaints and requests.",
  },
  {
    term: "Blocker",
    meaning: "An issue type that stops a project or story from shipping until resolved.",
    pmUses: "Create with linked project/story. Shows as red flag on sprint cards and red health on portfolio.",
  },
  {
    term: "Resourcing / capacity",
    meaning: "Hours each person has vs hours assigned from sprint stories this period.",
    pmUses: "Before sprint planning, check who is over-allocated (red). Click a cell to see exact assignments.",
  },
  {
    term: "Backlog",
    meaning: "Ordered list of all stories, ranked by priority (1 = do first). Lives under Projects → Backlog tab.",
    pmUses: "Weekly refinement: re-prioritize, add comments, pull top items into the next sprint.",
  },
];

export const PM_DAILY_WORKFLOW = [
  "Morning: Agent or Portfolio — what's blocked or at risk?",
  "Stand-up: Sprint board — move cards, note blockers as Issues",
  "Mid-day: Issues triage — assign owners, comment on open bugs",
  "Planning: Projects backlog — prioritize stories, check Resourcing before committing sprint",
  "Weekly: Reports + Financials — velocity trend and budget burn for leadership",
];
