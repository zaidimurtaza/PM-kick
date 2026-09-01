/**
 * Email design system — the visual language of uploads/email-templates
 * (sign-in-link / invite / email_signup) expressed as composable blocks.
 *
 * Every helper returns a `<tr>` so `shell()` can concatenate them in order.
 * Rules that keep these emails rendering in Outlook and Gmail:
 *   - tables for layout, never divs for structure
 *   - inline styles only, no <style> block, no shorthand `margin:0 auto`
 *   - all interpolated content passes through esc()
 */

/** Palette + type scale, read straight off the existing templates. */
export const T = {
  page: "#F6F5F1",
  card: "#FFFFFF",
  cardBorder: "#E5E2DA",
  ink: "#1C1C1A",
  body: "#55534D",
  label: "#45433E",
  muted: "#77756F",
  subtle: "#6B6963",
  soft: "#8A8881",
  faint: "#AAA79F",
  panel: "#FAF9F6",
  panelLine: "#E8E5DD",
  gold: "#9A7724",
  goldInk: "#8A691D",
  goldMid: "#C49A3A",
  goldPale: "#EFE5C7",
  goldWash: "#FBF6E8",
  goldLine: "#E5D6A8",
  chip: "#F1EFE9",
  chipLine: "#DDD9D0",
  font: "Arial, Helvetica, sans-serif",
} as const;

/** Status accents. Anything unmapped falls back to neutral gold. */
const STATUS_TONE: Record<string, { fg: string; bg: string; line: string }> = {
  done: { fg: "#2F6B4F", bg: "#EEF6F1", line: "#CBE3D6" },
  in_progress: { fg: "#8A691D", bg: "#FBF6E8", line: "#E5D6A8" },
  todo: { fg: "#55534D", bg: "#F4F2EC", line: "#E0DCD3" },
  backlog: { fg: "#77756F", bg: "#F4F2EC", line: "#E0DCD3" },
  overdue: { fg: "#8C3A33", bg: "#FBEFED", line: "#EBD0CB" },
  blocked: { fg: "#8C3A33", bg: "#FBEFED", line: "#EBD0CB" },
};

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Human label for a snake_case status/enum. */
export function humanize(value: string): string {
  return value.replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
}

/** The card's horizontal inset, shared by every block. */
const PAD = "0 36px";

/** Generic content row. */
export function block(inner: string, padding = PAD): string {
  return `<tr><td style="padding:${padding};">${inner}</td></tr>`;
}

/** Vertical space, as a row (margins collapse unreliably in Outlook). */
export function gap(px: number): string {
  return `<tr><td style="padding:0 36px;"><div style="height:${px}px; line-height:${px}px; font-size:0;">&nbsp;</div></td></tr>`;
}

/**
 * Lead paragraph under the header. Takes pre-escaped HTML so a caller can bold
 * one word — every dynamic value inside must already have passed through esc().
 */
export function paragraph(html: string, align: "left" | "center" = "center"): string {
  return block(`<p style="color:${T.body}; font-size:15px; line-height:1.7; margin:0; text-align:${align};">${html}</p>`);
}

/** Primary call to action — full-width dark button. */
export function button(href: string, label: string): string {
  return `<tr><td style="padding:26px 36px 8px 36px; text-align:center;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
<td style="background-color:${T.ink}; border-radius:9px;">
<a href="${esc(href)}" style="display:block; padding:15px 0; color:#FFFFFF; font-size:14px; font-weight:bold; text-decoration:none; border-radius:9px; text-align:center;">${esc(label)}</a>
</td></tr></table></td></tr>`;
}

/** Secondary text link, centered under the CTA. */
export function textLink(href: string, label: string): string {
  return block(
    `<p style="margin:14px 0 0 0; text-align:center;"><a href="${esc(href)}" style="color:${T.gold}; font-size:13px; text-decoration:none;">${esc(label)}</a></p>`,
  );
}

/** The soft inset panel used for "a few things to know" / step lists. */
export function panel(inner: string, title?: string): string {
  const heading = title
    ? `<div style="color:${T.ink}; font-size:13px; font-weight:bold; margin-bottom:12px;">${esc(title)}</div>`
    : "";
  return `<tr><td style="padding:28px 36px 0 36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${T.panel}; border-radius:12px; border:1px solid ${T.panelLine};">
<tr><td style="padding:20px 22px;">${heading}${inner}</td></tr></table></td></tr>`;
}

/** A monospace-ish key chip, e.g. PM-142. */
export function keyChip(taskKey: string): string {
  return `<span style="display:inline-block; background-color:${T.chip}; border:1px solid ${T.chipLine}; border-radius:5px; padding:2px 7px; color:${T.gold}; font-size:11px; font-weight:bold; letter-spacing:0.3px;">${esc(taskKey)}</span>`;
}

/** A status pill. */
export function statusPill(status: string): string {
  const tone = STATUS_TONE[status] ?? { fg: T.goldInk, bg: T.goldWash, line: T.goldLine };
  return `<span style="display:inline-block; background-color:${tone.bg}; border:1px solid ${tone.line}; border-radius:20px; padding:3px 10px; color:${tone.fg}; font-size:11px; font-weight:bold;">${esc(humanize(status))}</span>`;
}

export interface RecordCardInput {
  taskKey?: string | null;
  title: string;
  href?: string;
  /** Small label/value pairs rendered under the title. */
  meta?: { label: string; value: string }[];
  status?: string | null;
}

/**
 * The workhorse for transactional emails: one bordered card describing the
 * record the email is about. Replaces the big hero illustration on
 * high-frequency mail, where an illustration every time becomes noise.
 */
export function recordCard(record: RecordCardInput): string {
  const heading = record.taskKey ? `${keyChip(record.taskKey)}&nbsp;&nbsp;` : "";
  const status = record.status ? `&nbsp;&nbsp;${statusPill(record.status)}` : "";
  const title = record.href
    ? `<a href="${esc(record.href)}" style="color:${T.ink}; text-decoration:none;">${esc(record.title)}</a>`
    : esc(record.title);
  const meta = (record.meta ?? []).filter(m => m.value).map(m =>
    `<tr>
<td width="96" valign="top" style="padding-top:9px; color:${T.soft}; font-size:12px;">${esc(m.label)}</td>
<td valign="top" style="padding-top:9px; color:${T.label}; font-size:13px;">${esc(m.value)}</td>
</tr>`).join("");

  return `<tr><td style="padding:26px 36px 0 36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${T.card}; border-radius:12px; border:1px solid ${T.cardBorder};">
<tr><td style="padding:20px 22px;">
<div style="margin-bottom:10px;">${heading}${status}</div>
<div style="color:${T.ink}; font-size:16px; font-weight:bold; line-height:1.45;">${title}</div>
${meta ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${meta}</table>` : ""}
</td></tr></table></td></tr>`;
}

/** Quoted comment / mention excerpt. */
export function quote(text: string, author: string): string {
  return `<tr><td style="padding:20px 36px 0 36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${T.goldWash}; border-radius:12px; border:1px solid ${T.goldLine};">
<tr><td style="padding:18px 22px;">
<div style="color:${T.goldInk}; font-size:12px; font-weight:bold; margin-bottom:8px;">${esc(author)}</div>
<div style="color:${T.body}; font-size:14px; line-height:1.65;">${esc(text)}</div>
</td></tr></table></td></tr>`;
}

export interface StatInput { label: string; value: string | number; delta?: string | null }

/** A row of up to four headline numbers. The digest's top band. */
export function stats(items: StatInput[]): string {
  if (!items.length) return "";
  const width = Math.floor(100 / items.length);
  const cells = items.map(s => `<td width="${width}%" valign="top" style="padding:0 6px;">
<div style="color:${T.ink}; font-size:26px; font-weight:bold; line-height:1.1;">${esc(s.value)}</div>
<div style="color:${T.soft}; font-size:11px; line-height:1.5; padding-top:5px;">${esc(s.label)}</div>
${s.delta ? `<div style="color:${T.gold}; font-size:11px; font-weight:bold; padding-top:3px;">${esc(s.delta)}</div>` : ""}
</td>`).join("");
  return `<tr><td style="padding:26px 30px 0 30px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table></td></tr>`;
}

export interface BarInput { label: string; value: number; caption?: string }

/**
 * Horizontal bar chart, drawn with nested tables so it survives image blocking.
 * Bars are scaled against the largest value, never against a zero max.
 */
export function bars(items: BarInput[], title?: string): string {
  if (!items.length) return "";
  const max = Math.max(...items.map(i => i.value), 1);
  const rows = items.map(i => {
    const pct = Math.max(2, Math.round((i.value / max) * 100));
    return `<tr>
<td width="34%" valign="middle" style="padding:7px 10px 7px 0; color:${T.label}; font-size:12px;">${esc(i.label)}</td>
<td valign="middle" style="padding:7px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="${pct}%" style="background-color:${T.goldMid}; border-radius:4px; height:8px; line-height:8px; font-size:0;">&nbsp;</td>
<td style="font-size:0; line-height:8px;">&nbsp;</td>
</tr></table></td>
<td width="52" valign="middle" align="right" style="padding:7px 0 7px 10px; color:${T.ink}; font-size:12px; font-weight:bold;">${esc(i.caption ?? i.value)}</td>
</tr>`;
  }).join("");
  return panel(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`, title);
}

export interface ListItem { taskKey?: string | null; title: string; href?: string; note?: string }

/** Compact linked list of records — "what's due", "what moved". */
export function list(items: ListItem[], title?: string): string {
  if (!items.length) return "";
  const rows = items.map((i, idx) => {
    const label = i.taskKey ? `${keyChip(i.taskKey)}&nbsp;&nbsp;` : "";
    const title = i.href
      ? `<a href="${esc(i.href)}" style="color:${T.ink}; text-decoration:none; font-weight:bold;">${esc(i.title)}</a>`
      : `<span style="color:${T.ink}; font-weight:bold;">${esc(i.title)}</span>`;
    return `<tr><td style="padding:${idx ? "12px" : "0"} 0 0 0; ${idx ? `border-top:1px solid ${T.panelLine};` : ""}">
<div style="padding-top:${idx ? "12px" : "0"};">${label}<span style="font-size:13px;">${title}</span></div>
${i.note ? `<div style="color:${T.soft}; font-size:12px; padding-top:4px;">${esc(i.note)}</div>` : ""}
</td></tr>`;
  }).join("");
  return panel(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`, title);
}

/** Numbered steps, as in the invite template. */
export function steps(items: string[], title?: string): string {
  const rows = items.map((s, i) => `<tr>
<td width="28" valign="top" style="padding-right:12px;">
<div style="width:22px; height:22px; background-color:${T.goldPale}; border-radius:50%; color:${T.goldInk}; font-size:11px; font-weight:bold; text-align:center; line-height:22px;">${i + 1}</div>
</td>
<td style="color:${T.label}; font-size:13px; padding-bottom:${i === items.length - 1 ? 0 : 14}px;">${esc(s)}</td>
</tr>`).join("");
  return panel(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`, title);
}

export function divider(): string {
  return `<tr><td style="padding:28px 36px 0 36px;"><hr style="border:none; border-top:1px solid ${T.panelLine}; margin:0;"></td></tr>`;
}

export interface ShellInput {
  /** Inbox preview line. Never rendered visibly. */
  preheader: string;
  /** Small uppercase kicker above the title. */
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** Optional hero SVG (see art.ts). Reserved for digests and lifecycle mail. */
  art?: string;
  /** Pre-rendered `<tr>` blocks, in order. */
  blocks: string[];
  /** Small print above the copyright. */
  footerNote?: string;
  /** Absolute URL to the recipient's notification settings. */
  preferencesUrl?: string;
  brand?: string;
}

/** Wraps blocks in the page + card chrome shared by every template. */
export function shell(input: ShellInput): string {
  const brand = input.brand ?? "Pulse";
  const art = input.art
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:30px auto 0 auto;"><tr><td>${input.art}</td></tr></table>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(input.title)}</title>
</head>
<body style="margin:0; padding:0; background-color:${T.page}; font-family:${T.font};">
<div style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent; height:0; width:0;">${esc(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${T.page}; padding:40px 0;">
<tr><td align="center">
<table role="presentation" width="500" cellpadding="0" cellspacing="0" style="background-color:${T.card}; border-radius:16px; overflow:hidden; border:1px solid ${T.cardBorder};">

<tr><td style="padding:40px 36px 0 36px; text-align:center;">
<div style="font-size:13px; font-weight:bold; letter-spacing:0.5px; color:${T.goldInk};">${esc(input.eyebrow.toUpperCase())}</div>
<h1 style="color:${T.ink}; font-size:28px; line-height:1.3; margin:14px 0 0 0; font-weight:700;">${esc(input.title)}</h1>
${input.subtitle ? `<p style="color:${T.muted}; font-size:15px; line-height:1.6; margin:12px 0 0 0;">${esc(input.subtitle)}</p>` : ""}
${art}
<div style="height:${input.art ? 30 : 4}px;"></div>
</td></tr>

${input.blocks.join("\n")}

${divider()}

<tr><td style="padding:20px 36px 32px 36px; text-align:center;">
${input.footerNote ? `<p style="color:${T.soft}; font-size:12px; line-height:1.6; margin:0;">${esc(input.footerNote)}</p>` : ""}
${input.preferencesUrl ? `<p style="margin:12px 0 0 0;"><a href="${esc(input.preferencesUrl)}" style="color:${T.soft}; font-size:12px; text-decoration:underline;">Manage email preferences</a></p>` : ""}
<p style="color:${T.faint}; font-size:11px; margin:14px 0 0 0;">© ${new Date().getFullYear()} ${esc(brand)}. All rights reserved.</p>
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Strips tags for the text/plain alternative. */
export function toPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<\/(tr|p|div|h1|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .split("\n").map(l => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean)
    .join("\n");
}
