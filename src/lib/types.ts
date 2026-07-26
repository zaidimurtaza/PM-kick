/** Domain types — persisted in Supabase Postgres */

export type Role = "admin" | "pm" | "engineer" | "viewer";
export type OrgRole = "org_admin" | "member";
export type TeamRole = "lead" | "contributor" | "viewer";
export type HealthColor = "green" | "amber" | "red";
export type Lane = "now" | "next" | "later";
export type IssueType = "bug" | "request" | "complaint" | "blocker";
export type IssueSeverity = "low" | "medium" | "high" | "critical";
export type IssueStatus = "open" | "in_progress" | "resolved" | "closed";
export type StoryStatus = "backlog" | "todo" | "in_progress" | "done";
export type TaskStatus = StoryStatus;
export type TaskType = "feature" | "bug" | "chore" | "spike" | "design" | "research";
export type TaskLinkType = "relates_to" | "blocks" | "duplicates";
/** Fixed palette shared by label chips and type/status glyphs. */
export type LabelColor =
  | "amber" | "blue" | "green" | "red" | "violet"
  | "cyan" | "pink" | "orange" | "teal" | "slate";
export type EpicStatus = "planned" | "active" | "done";
export type SprintStatus = "planned" | "active" | "completed";
export type ProjectStatus = "active" | "completed" | "on_hold" | "planning";
export type FileKind = "folder" | "file";

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
}

export interface Team {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
}

export interface User {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: Role;
  team: string;
  orgRole?: OrgRole;
}

export interface Project {
  id: string;
  tenantId: string;
  teamId: string;
  name: string;
  status: ProjectStatus;
  healthColor: HealthColor;
  ownerId: string;
  startDate: string;
  targetDate: string | null;
  budgetTotal: number;
  budgetSpent: number;
  description: string;
  dependencies: string[];
}

export interface Epic {
  id: string;
  tenantId: string;
  teamId: string;
  projectId: string | null;
  title: string;
  description: string;
  status: EpicStatus;
  lane: Lane;
  budgetAllocated: number | null;
  budgetApprovedById: string | null;
  budgetApprovedAt: string | null;
}

export interface Story {
  id: string;
  tenantId: string;
  teamId: string;
  epicId: string;
  sprintId: string | null;
  /** Human-readable key, e.g. ENG-142. */
  taskKey: string;
  taskNumber: number;
  type: TaskType;
  title: string;
  description: string;
  points: number;
  priority: number;
  /** Manual backlog position. Fractional so a drag rewrites one row, not the column. */
  rank: number;
  /** Colour labels attached to this task (from the labels table). */
  labels: Label[];
  status: StoryStatus;
  ownerId: string;
  createdById: string;
  updatedById: string;
  updatedAt: string;
  dueDate: string | null;
  externalTicketId: string;
  actualHours: number;
  actualCost: number;
}

export type Task = Story;

export type NotificationType =
  | "assigned" | "mentioned" | "commented" | "status_changed" | "linked"
  | "calendar_invite" | "calendar_updated" | "calendar_reminder";

export interface AppNotification {
  id: string;
  type: NotificationType;
  actorName: string;
  body: string;
  taskId: string | null;
  taskKey: string | null;
  taskTitle: string | null;
  teamSlug: string | null;
  calendarEventId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  body: string;
  done: boolean;
  position: number;
}

export interface Watcher {
  userId: string;
  name: string;
}

export interface Label {
  id: string;
  tenantId: string;
  name: string;
  color: LabelColor;
}

/** A task link resolved for display — the "other" task plus the relation. */
export interface TaskLinkRef {
  linkId: string;
  type: TaskLinkType;
  /** Direction relative to the task being viewed. */
  direction: "outward" | "inward";
  task: TaskRef;
}

/** Minimal task descriptor for reference badges / link lists. */
export interface TaskRef {
  id: string;
  taskKey: string;
  title: string;
  status: StoryStatus;
  type: TaskType;
  teamSlug: string;
}

export interface TaskFileRef {
  id: string;
  fileNodeId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  projectId: string | null;
}

export interface Sprint {
  id: string;
  tenantId: string;
  teamId: string;
  team: string;
  name: string;
  goal: string;
  startDate: string;
  endDate: string;
  status: SprintStatus;
}

export interface SprintItem {
  id: string;
  sprintId: string;
  storyId: string;
  status: StoryStatus;
}

export interface Issue {
  id: string;
  tenantId: string;
  type: IssueType;
  title: string;
  severity: IssueSeverity;
  status: IssueStatus;
  reporterId: string;
  ownerId: string;
  linkedProjectId: string | null;
  linkedStoryId: string | null;
  createdAt: string;
  stepsToReproduce?: string;
  customerName?: string;
  category?: string;
}

export interface Comment {
  id: string;
  tenantId: string;
  objectType: string;
  objectId: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface TimeEntry {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string;
  taskId: string | null;
  hours: number;
  date: string;
  billable: boolean;
  note: string;
  /** Rates snapshotted at entry time so later rate changes don't rewrite history. */
  costRate: number;
  billRate: number;
}

export interface MemberRate {
  userId: string;
  costRate: number | null;
  billRate: number | null;
  weeklyHours: number;
}

export interface TaskStatusEvent {
  id: string;
  taskId: string;
  sprintId: string | null;
  fromStatus: StoryStatus | null;
  toStatus: StoryStatus;
  points: number;
  createdAt: string;
}

export interface Capacity {
  id: string;
  tenantId: string;
  userId: string;
  sprintId: string;
  hoursAvailable: number;
  hoursAssigned: number;
}

export interface Integration {
  id: string;
  tenantId: string;
  provider: string;
  webhookUrl: string;
  syncStatus: string;
}

export interface FileNode {
  id: string;
  tenantId: string;
  teamId?: string;
  projectId: string | null;
  parentId: string | null;
  kind: FileKind;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  storageKey?: string;
  uploadedById?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Invitation {
  id: string;
  organizationId: string;
  email: string;
  orgRole: OrgRole;
  teamRoles: { teamId: string; role: TeamRole }[];
  token: string;
  status: string;
  expiresAt: string;
}

/** @deprecated alias */
export type Tenant = Organization;

export interface CurrentUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: Role;
  orgRole: OrgRole;
  team: string;
  tenantName?: string;
  teamIds: string[];
  teams?: { id: string; name: string; slug: string; role: TeamRole }[];
  /** True when email is in PLATFORM_ADMIN_EMAILS (server-computed). */
  isPlatformAdmin?: boolean;
}
