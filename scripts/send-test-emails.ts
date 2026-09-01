/**
 * Renders every notification template with sample content and sends it through
 * the real Edge Function, so the whole set can be reviewed in one inbox.
 *
 * Auth mail (confirm / invite / magic link) is deliberately not included — that
 * is sent by Supabase Auth from its own templates, not by this code.
 *
 *   npm run email:test -- someone@example.com [Recipient Name] [Workspace]
 */
import { renderSample, SAMPLE_KINDS } from "../src/lib/email/samples";
import { isEmailConfigured, sendBatch, sendEmail } from "../src/lib/email/transport";
import type { EmailKind } from "../src/lib/email/events";

const [to, name = "Murtaza", org = "Pulse"] = process.argv.slice(2);

if (!to) {
  console.error("usage: npm run email:test -- <address> [name] [workspace]");
  process.exit(1);
}

if (!isEmailConfigured()) {
  console.error("NOTIFY_FUNCTION_URL and NOTIFY_FUNCTION_SECRET must both be set in .env.local");
  process.exit(1);
}

console.log(`Sending ${SAMPLE_KINDS.length} templates to ${to}`);
console.log(`Links point at ${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}\n`);

const results = await sendBatch(
  SAMPLE_KINDS as EmailKind[],
  async (kind) => {
    const message = renderSample(kind, name, org);
    const result = await sendEmail({ to, ...message });
    const mark = result.ok ? "sent  " : "FAILED";
    console.log(`${mark} ${kind.padEnd(18)} ${message.subject}`);
    if (!result.ok) console.log(`       └─ ${result.error ?? "skipped"}`);
    return result;
  },
  3,
);

const sent = [...results.values()].filter(r => r.ok).length;
console.log(`\n${sent}/${SAMPLE_KINDS.length} delivered to the function.`);
process.exit(sent === SAMPLE_KINDS.length ? 0 : 1);
