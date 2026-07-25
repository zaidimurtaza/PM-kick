/** Regex for task keys like ENG-142, SH-717. */
export const TASK_KEY_RE = /\b([A-Z][A-Z0-9]{1,9})-(\d+)\b/g;

/** Regex for pasted task URLs — captures the task UUID. */
export const TASK_URL_RE = /https?:\/\/[^\s)]+\/teams\/[^/\s]+\/tasks\/([0-9a-f-]{36})/gi;

/** Pulls a task UUID from a task detail href, if present. */
export const TASK_HREF_RE = /\/teams\/[^/]+\/tasks\/([0-9a-f-]{36})/i;

/**
 * Parses a task id from a task detail URL or href.
 * @param {string} href - Absolute or relative task URL
 * @returns {string | null} Task UUID when matched
 */
export function parseTaskIdFromHref(href: string): string | null {
  const m = href.match(TASK_HREF_RE);
  return m?.[1] ?? null;
}

/**
 * Replaces markdown links to task URLs with bare task keys once resolved.
 * @param {string} text - Markdown source
 * @param {Map<string, string>} idToKey - Map of task id → task key
 * @returns {string} Normalized markdown
 */
export function normalizeTaskRefsInMarkdown(text: string, idToKey: Map<string, string>): string {
  let out = replaceTaskUrlsWithKeys(text, idToKey);
  out = out.replace(
    /\[([^\]]*)\]\((https?:\/\/[^\s)]+\/teams\/[^/\s]+\/tasks\/([0-9a-f-]{36}))\)/gi,
    (_match, _label: string, _url: string, id: string) => idToKey.get(id) ?? _match,
  );
  return out;
}

/**
 * Extracts unique task keys and ids referenced in free text (descriptions, comments).
 * @param {string} text - Source text to scan
 * @returns {{ keys: string[]; ids: string[] }} Deduped keys and ids
 */
export function extractTaskRefs(text: string): { keys: string[]; ids: string[] } {
  const keys = new Set<string>();
  const ids = new Set<string>();
  const urlSpans: { start: number; end: number }[] = [];

  for (const m of text.matchAll(TASK_URL_RE)) {
    ids.add(m[1]!);
    urlSpans.push({ start: m.index!, end: m.index! + m[0].length });
  }

  for (const m of text.matchAll(TASK_KEY_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (urlSpans.some(s => start >= s.start && end <= s.end)) continue;
    keys.add(m[0]!);
  }

  return { keys: [...keys], ids: [...ids] };
}

/**
 * Replaces pasted task URLs in text with their task keys once resolved.
 * Unresolved ids are left as-is.
 * @param {string} text - Text possibly containing task URLs
 * @param {Map<string, string>} idToKey - Map of task id → task key
 * @returns {string} Text with URLs replaced by keys where known
 */
export function replaceTaskUrlsWithKeys(text: string, idToKey: Map<string, string>): string {
  return text.replace(TASK_URL_RE, (url, id: string) => idToKey.get(id) ?? url);
}
