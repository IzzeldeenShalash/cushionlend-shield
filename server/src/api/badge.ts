/**
 * The embeddable credit passport badge (GET /api/v1/credit/{address}/badge.svg).
 *
 * The grade rule is the client's (client/src/features/credit/grade.ts,
 * spec/DECISIONS.md), ported here because components share no source; the
 * badge tests pin both to the same table. Every text in the SVG is escaped.
 */

/** Letter grade of the closed loans repaid as borrower. */
export function grade(repaid: number, defaulted: number): string {
  const closed = repaid + defaulted;
  if (closed === 0) return "New";
  const rate = repaid / closed;
  if (rate === 1 && closed >= 5) return "A+";
  if (rate >= 0.95) return "A";
  if (rate >= 0.85) return "B";
  if (rate >= 0.7) return "C";
  if (rate >= 0.5) return "D";
  return "F";
}

export type Badge = {
  label: string;
  message: string;
  color: string;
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

/** The badge's words from the borrower record: "Grade A+ · 8/8 repaid". */
export function badgeOf(b: { repaid: number; defaulted: number }): Badge {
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

/** A neutral badge when the record cannot be read right now. */
export const UNAVAILABLE: Badge = {
  label: "CushionLend",
  message: "Record unavailable",
  color: NEUTRAL,
  grade: null,
};

/** Escape text for SVG text and attribute content. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const width = (text: string) =>
  Math.ceil(
    [...text].reduce(
      (w, ch) =>
        w + (/[il.·:'|! ]/.test(ch) ? 3.6 : /[A-Z+mw]/.test(ch) ? 8 : 6.6),
      0,
    ),
  );

/** A flat two-part SVG badge, 20px high. */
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
