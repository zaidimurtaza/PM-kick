/**
 * The only place this app talks to an email provider.
 *
 * Delivery is a Supabase Edge Function (`notify-dynamic`) that accepts a fully
 * rendered message and relays it. Keeping the templates in this repo — rather
 * than in the function — means they are versioned, typed and testable with the
 * rest of the app, and the function stays a dumb, stable relay.
 *
 * Nothing here throws. A send either succeeds or reports why, and the caller
 * (the outbox drain) decides whether to retry.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendResult {
  ok: boolean;
  /** Set when the transport is not configured — treated as "skip", not "fail". */
  skipped?: boolean;
  error?: string;
}

const TIMEOUT_MS = 10_000;

/**
 * `notify-dynamic` checks two independent things, so it needs two credentials:
 *
 *   NOTIFY_FUNCTION_TOKEN  — the Supabase gateway's bearer. The function is
 *                            deployed with Verify JWT ON, so this must be the
 *                            anon/publishable key of the project that HOSTS the
 *                            function, which is not necessarily this app's.
 *   NOTIFY_FUNCTION_SECRET — the function's own shared secret, which it reads
 *                            from the `x-signup-secret` header. The header name
 *                            is inherited from its notify-signup ancestor; it is
 *                            the function's contract, not a typo.
 */
function authHeaders(): Record<string, string> {
  const token = process.env.NOTIFY_FUNCTION_TOKEN;
  const secret = process.env.NOTIFY_FUNCTION_SECRET;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(secret ? { "x-signup-secret": secret } : {}),
  };
}

/** True when the URL and both credentials the function requires are present. */
export function isEmailConfigured(): boolean {
  return !!(process.env.NOTIFY_FUNCTION_URL
    && process.env.NOTIFY_FUNCTION_TOKEN
    && process.env.NOTIFY_FUNCTION_SECRET);
}

/** Absolute origin used to build every link in an email. */
export function appUrl(path = ""): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return path ? `${base}${path.startsWith("/") ? path : `/${path}`}` : base;
}

/**
 * Sends one message through the Edge Function.
 * @param {EmailMessage} message - Recipient + rendered content
 * @returns {Promise<SendResult>} Outcome; never throws
 */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!isEmailConfigured()) return { ok: false, skipped: true };

  try {
    const response = await fetch(process.env.NOTIFY_FUNCTION_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({
        to: message.to,
        subject: message.subject,
        // The function switches on contentType and sends that one body. `text`
        // rides along unused today, so it becomes the plain-text alternative for
        // free if the function is ever upgraded to send multipart.
        contentType: "html",
        html: message.html,
        text: message.text,
        // The function reads the sender as `from_email`, not `from`.
        ...(process.env.NOTIFY_EMAIL_FROM ? { from_email: process.env.NOTIFY_EMAIL_FROM } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (response.ok) return { ok: true };
    // Body is read for the error only; it is capped so a provider dumping an
    // HTML error page cannot bloat the outbox row.
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    return { ok: false, error: `${response.status} ${detail}`.trim() };
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return { ok: false, error: message === "TimeoutError" ? "provider timeout" : message };
  }
}

/**
 * Sends a batch with bounded concurrency. The Edge Function fans out to a real
 * provider, so this caps in-flight requests rather than firing a whole drain at
 * once and tripping provider rate limits.
 * @template T
 * @param {T[]} items - Work items
 * @param {(item: T) => Promise<SendResult>} send - Per-item sender
 * @param {number} [concurrency] - Max in-flight sends
 * @returns {Promise<Map<T, SendResult>>} Result per item
 */
export async function sendBatch<T>(
  items: T[],
  send: (item: T) => Promise<SendResult>,
  concurrency = 5,
): Promise<Map<T, SendResult>> {
  const results = new Map<T, SendResult>();
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const item = items[cursor++]!;
      results.set(item, await send(item));
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}
