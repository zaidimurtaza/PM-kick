import type { Story, StoryStatus, TaskType } from "@/lib/types";

/** Task as returned by the detail API — the Story plus resolved display names. */
export interface DetailTask extends Story {
  ownerName: string;
  epicTitle: string;
  sprintName: string | null;
  /** Display name of whoever last touched the task (for attribution). */
  updatedByName: string;
}

/** A comment with its author's display name (resolved server-side). */
export interface CommentItem {
  id: string;
  body: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

/** A status-change entry for the activity feed. */
export interface ActivityItem {
  id: string;
  fromStatus: StoryStatus | null;
  toStatus: StoryStatus;
  actorName: string;
  createdAt: string;
}

export interface MemberOption { id: string; name: string }
export interface EpicOption { id: string; title: string }
export interface SprintOption { id: string; name: string; status: string }

/** The three-flag permission set the detail route hands back. */
export interface Permissions {
  canEdit: boolean;
  canManage: boolean;
  canDelete: boolean;
}

/** Every field the PATCH route accepts, all optional. */
export type TaskPatch = Partial<{
  title: string;
  description: string;
  status: StoryStatus;
  ownerId: string;
  sprintId: string | null;
  points: number;
  priority: number;
  epicId: string;
  type: TaskType;
  labelIds: string[];
  /** "YYYY-MM-DD" to set, or null to clear. */
  dueDate: string | null;
}>;

/** Applies a patch and reports success; implementations surface their own errors. */
export type PatchFn = (patch: TaskPatch) => Promise<boolean>;
