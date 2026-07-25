"use client";

import { extractTaskRefs } from "@/lib/task-ref-utils";
import type { TaskLinkRef } from "@/lib/types";

/**
 * Scans text for task references and creates `relates_to` links for any not
 * already linked. Skips self-references. Returns newly created links.
 * @param {object} opts - Sync options
 * @returns {Promise<TaskLinkRef[]>} Newly created link records
 */
export async function syncDetectedTaskLinks(opts: {
  slug: string;
  taskId: string;
  text: string;
  existingLinks: TaskLinkRef[];
}): Promise<TaskLinkRef[]> {
  const { slug, taskId, text, existingLinks } = opts;
  const { keys, ids } = extractTaskRefs(text);
  if (!keys.length && !ids.length) return [];

  const linkedIds = new Set(existingLinks.map(l => l.task.id));
  const created: TaskLinkRef[] = [];

  // Resolve keys to ids in one batch.
  const params = new URLSearchParams();
  if (keys.length) params.set("keys", keys.join(","));
  if (ids.length) params.set("ids", ids.join(","));
  const res = await fetch(`/api/tasks/resolve?${params}`);
  const data = res.ok ? await res.json() : { refs: [] };
  const refs: { id: string; taskKey: string }[] = data.refs || [];

  const targetIds = new Set<string>(ids);
  for (const r of refs) targetIds.add(r.id);

  for (const targetId of targetIds) {
    if (targetId === taskId || linkedIds.has(targetId)) continue;
    const linkRes = await fetch(`/api/teams/${slug}/tasks/${taskId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetTaskId: targetId, type: "relates_to" }),
    });
    const d = await linkRes.json().catch(() => ({}));
    if (linkRes.ok && d.link) {
      created.push(d.link);
      linkedIds.add(targetId);
    }
  }

  return created;
}

/**
 * Resolves task ids from pasted URLs and returns a map id → taskKey.
 * @param {string[]} ids - Task UUIDs to resolve
 * @returns {Promise<Map<string, string>>} Resolved id → key map
 */
export async function resolveTaskKeys(ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!ids.length) return map;
  const params = new URLSearchParams({ ids: ids.join(",") });
  const res = await fetch(`/api/tasks/resolve?${params}`);
  if (!res.ok) return map;
  const data = await res.json();
  for (const r of data.refs || []) map.set(r.id, r.taskKey);
  return map;
}
