import { grade } from "./grade.js";

/**
 * The embeddable passport badge. The server renders the same badge at
 * /api/v1/credit/{address}/badge.svg (server/src/api/badge.ts) from the
 * same record and grade rule; the client renders it only as an offline
 * preview (demo mode, or when the server cannot be reached).
 */

export type BadgeRecord = { repaid: number; defaulted: number };

export type Badge = {
  label: string;
  message: string;
  /** Background of the message half. */
  color: string;
  /** The grade, or null for a neutral badge. */
  grade: string | null;
};

const TONE: Record<string, string> = {
  "A+": "#1f7a3d",
  A: "#1f7a3d",
  B: "#3f6d16",
  C: "#8a5a00",
  D: "#a2470a",
  F: "#b3123a",
};
const NEUTRAL = "#6b5a60";

/** The badge's words: "Grade A+ · 8/8 repaid", or a neutral "No record". */
export function badgeOf(b: BadgeRecord): Badge {
  const closed = b.repaid + b.defaulted;
  if (closed === 0)
    return {
      label: "CushionLend",
      message: "No record",
      color: NEUTRAL,
      grade: null,
    };
  const g = grade(b.repaid, b.defaulted);
  return {
    label: "CushionLend",
    message: `Grade ${g} · ${b.repaid}/${closed} repaid`,
    color: TONE[g] ?? NEUTRAL,
    grade: g,
  };
}

/** Escape text for SVG and HTML text or attribute content. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Rough width of 11px Verdana-like text, enough to size the badge. */
const width = (text: string) =>
  Math.ceil(
    [...text].reduce(
      (w, ch) =>
        w + (/[il.·:'|! ]/.test(ch) ? 3.6 : /[A-Z+mw]/.test(ch) ? 8 : 6.6),
      0,
    ),
  );

/** A flat two-part SVG badge (20px high). Every text is escaped. */
export function badgeSvg(b: Badge): string {
  const lw = width(b.label) + 16;
  const mw = width(b.message) + 16;
  const w = lw + mw;
  const label = escapeXml(b.label);
  const message = escapeXml(b.message);
  const color = /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : NEUTRAL;
  const title = escapeXml(
    `${b.label}: ${b.message}. A record of past loans, not a credit rating.`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" viewBox="0 0 ${w} 20" role="img" aria-label="${escapeXml(`${b.label}: ${b.message}`)}"><title>${title}</title><clipPath id="r"><rect width="${w}" height="20" rx="4" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#5c0a1c"/><rect x="${lw}" width="${mw}" height="20" fill="${color}"/></g><g fill="#fff" font-family="Verdana,DejaVu Sans,Arial,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14" font-weight="700">${label}</text><text x="${lw + mw / 2}" y="14">${message}</text></g></svg>`;
}

/** The badge as a data URL, for an offline preview. */
export const badgeDataUrl = (b: Badge) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(badgeSvg(b))}`;

/** The badge's public URL on this origin. */
export const badgeUrl = (origin: string, address: string) =>
  `${origin}/api/v1/credit/${encodeURIComponent(address)}/badge.svg`;

/** HTML and Markdown that show the badge and link it to the passport page. */
export function badgeSnippets(origin: string, address: string) {
  const img = badgeUrl(origin, address);
  const page = `${origin}/app/credit/${encodeURIComponent(address)}`;
  const alt = "CushionLend Shield credit passport";
  return {
    html: `<a href="${escapeXml(page)}"><img src="${escapeXml(img)}" alt="${alt}" height="20"></a>`,
    markdown: `[![${alt}](${img})](${page})`,
  };
}
