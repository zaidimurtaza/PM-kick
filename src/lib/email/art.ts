/**
 * Hero illustrations, drawn in the same 260x150 workspace-window idiom as the
 * existing auth templates so digest mail sits beside them without a seam.
 *
 * Inline SVG (no <img>) means these survive image blocking, which is what the
 * auth templates already rely on. Reserved for digests and lifecycle mail —
 * high-frequency transactional mail uses recordCard() instead.
 */
import { T } from "./layout";

/** Shared chrome: the rounded window with its three dots. */
function frame(inner: string): string {
  return `<svg width="260" height="150" viewBox="0 0 260 150" xmlns="http://www.w3.org/2000/svg">
<rect x="18" y="15" width="224" height="120" rx="10" fill="#FAFAF8" stroke="${T.chipLine}"/>
<rect x="18" y="15" width="224" height="28" rx="10" fill="${T.chip}"/>
<circle cx="34" cy="29" r="3" fill="#C9C5BB"/><circle cx="45" cy="29" r="3" fill="#C9C5BB"/><circle cx="56" cy="29" r="3" fill="#C9C5BB"/>
${inner}</svg>`;
}

/** Weekly analytics — a rising bar chart with a trend line. */
export const analyticsArt = frame(`
<rect x="36" y="104" width="26" height="18" rx="3" fill="#E4E0D6"/>
<rect x="70" y="92" width="26" height="30" rx="3" fill="#DCD6C6"/>
<rect x="104" y="80" width="26" height="42" rx="3" fill="${T.goldLine}"/>
<rect x="138" y="66" width="26" height="56" rx="3" fill="${T.goldMid}"/>
<rect x="172" y="54" width="26" height="68" rx="3" fill="${T.gold}"/>
<path d="M49 96 L83 84 L117 72 L151 58 L185 46" fill="none" stroke="${T.ink}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3"/>
<circle cx="185" cy="46" r="3.5" fill="${T.ink}"/>
<rect x="210" y="54" width="18" height="68" rx="3" fill="#F1EFE9"/>`);

/** Daily agenda — a short checklist, two items already ticked. */
export const agendaArt = frame(`
<rect x="36" y="56" width="80" height="6" rx="3" fill="#D9D5CC"/>
<rect x="36" y="74" width="190" height="20" rx="5" fill="${T.goldWash}" stroke="${T.goldLine}"/>
<path d="M47 84 l4 4 7 -8" stroke="${T.gold}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="68" y="81" width="120" height="6" rx="3" fill="${T.goldLine}"/>
<rect x="36" y="100" width="190" height="20" rx="5" fill="#FFFFFF" stroke="#E2DED5"/>
<circle cx="51" cy="110" r="5" fill="none" stroke="#D2CEC4" stroke-width="2"/>
<rect x="68" y="107" width="96" height="6" rx="3" fill="#E4E0D6"/>`);

/** Mentions and comments — a thread with a highlighted reply. */
export const mentionArt = frame(`
<rect x="36" y="56" width="120" height="30" rx="8" fill="#FFFFFF" stroke="#E2DED5"/>
<rect x="48" y="66" width="72" height="5" rx="2.5" fill="#E4E0D6"/>
<rect x="48" y="75" width="46" height="5" rx="2.5" fill="#EDEAE2"/>
<rect x="104" y="94" width="122" height="30" rx="8" fill="${T.goldWash}" stroke="${T.goldLine}"/>
<rect x="116" y="104" width="74" height="5" rx="2.5" fill="${T.goldLine}"/>
<rect x="116" y="113" width="52" height="5" rx="2.5" fill="#EFE3C4"/>
<circle cx="212" cy="70" r="12" fill="${T.goldPale}"/>
<text x="212" y="75" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="bold" fill="${T.goldInk}">@</text>`);

/** Calendar — a week strip with one event block. */
export const calendarArt = frame(`
<rect x="36" y="56" width="190" height="6" rx="3" fill="#D9D5CC"/>
${[0, 1, 2, 3, 4].map(i => `<rect x="${36 + i * 39}" y="72" width="30" height="8" rx="3" fill="#EDEAE2"/>`).join("")}
<rect x="114" y="88" width="30" height="34" rx="5" fill="${T.goldMid}"/>
<rect x="36" y="88" width="30" height="18" rx="5" fill="#F1EFE9"/>
<rect x="75" y="88" width="30" height="26" rx="5" fill="#F1EFE9"/>
<rect x="153" y="88" width="30" height="14" rx="5" fill="#F1EFE9"/>
<rect x="192" y="88" width="30" height="22" rx="5" fill="#F1EFE9"/>`);
