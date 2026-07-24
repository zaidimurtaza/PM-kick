/**
 * Human-readable record keys (Jira/Linear-style) from internal IDs.
 * @param {string} id - Internal id like iss-12 or prj-3
 * @returns {string} Display key like ISS-12
 */
export function formatRecordKey(id: string): string {
  const [prefix, num] = id.split("-");
  if (!prefix || !num) return id.toUpperCase();
  return `${prefix.toUpperCase()}-${num}`;
}

const ISSUE_TYPE_PREFIX: Record<string, string> = {
  bug: "BUG",
  request: "REQ",
  complaint: "CMP",
  blocker: "BLK",
};

/**
 * Jira-style issue key with type prefix (e.g. BUG-12).
 * @param {string} id - Internal issue id
 * @param {string} type - Issue type
 * @returns {string} Display key
 */
export function formatIssueKey(id: string, type: string): string {
  const num = id.split("-")[1] || id;
  const prefix = ISSUE_TYPE_PREFIX[type] || "ISS";
  return `${prefix}-${num}`;
}
