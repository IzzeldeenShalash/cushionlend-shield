import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Questions answered from the repository's own documentation: the same
 * document set the client's Docs page publishes (client/build/docs-index.mjs
 * lists it; a test keeps the two lists equal). Each document is split at its
 * headings into sections, and a small BM25 index ranks sections for a
 * question. Section anchors follow the Docs page's own heading ids, so a
 * cited section opens at `/docs?doc=<id>#<anchor>`. Missing files are
 * skipped; with none at all the feature is off.
 */
export const DOC_FILES: readonly (readonly [path: string, title: string])[] = [
  ["README.md", "Protocol Overview"],
  ["docs/README.md", "Documentation Index"],
  ["docs/operations/README.md", "Operations Guide"],
  ["docs/operations/configuration.md", "Configuration Guide"],
  ["docs/operations/environment.md", "Development Environment"],
  ["docs/operations/preprod.md", "Preprod Deployment"],
  ["docs/operations/direct-exit.md", "Direct Exit Guide"],
  ["docs/operations/fixtures.md", "Reproducible Fixtures"],
  ["docs/architecture/README.md", "Architecture"],
  ["spec/PROTOCOL_SPEC.md", "Protocol Specification v1"],
  ["spec/PRODUCT_SPEC.md", "Product Scope"],
  ["MCP.md", "Master Specification"],
  ["spec/ECONOMICS.md", "Economic Calculator"],
  ["spec/TRANSACTION_KERNEL.md", "Transaction Kernel"],
  ["spec/LIBRARY_INTEGRATION.md", "Integration Guide"],
  ["spec/COMPATIBILITY.md", "Compatibility"],
  ["docs/operations/indexer.md", "Chain Indexer"],
  ["spec/README.md", "Specification Index"],
  ["docs/api/README.md", "Read API Reference"],
  ["spec/REPAYMENT_CLI.md", "Exit CLI Reference"],
  ["spec/THREAT_MODEL.md", "Threat Model"],
  ["docs/limitations/README.md", "Limitations and Risks"],
  ["docs/provenance/README.md", "Provenance"],
  ["docs/operations/quality.md", "Quality and Scans"],
  ["spec/DECISIONS.md", "Engineering Decisions"],
  ["spec/RELEASE.md", "Release Process"],
];

/** The Docs page's id for a document path. */
export const docId = (path: string) =>
  path
    .replace(/\.md$/, "")
    .replace(/\/README$/, "")
    .toLowerCase();

/** A section cited with an answer, with the Docs page link that opens it. */
export type DocSource = {
  /** Fact id: `doc:<docId>#<anchor>` (no anchor for the document's top). */
  id: string;
  doc: string;
  title: string;
  section: string;
  anchor: string | null;
  /** `/docs?doc=<id>#<anchor>`, a client route. */
  path: string;
  excerpt: string;
};

/** A passage of about a paragraph or two, the unit that is ranked. */
type Passage = {
  doc: string;
  title: string;
  heading: string;
  anchor: string | null;
  text: string;
  terms: Map<string, number>;
  length: number;
};

/** Words per passage: long sections rank by their best passage. */
const PASSAGE_WORDS = 140;

/** A section's paragraphs grouped (or cut) into passages. */
function passagesOf(paragraphs: string[]): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let count = 0;
  const end = () => {
    if (current.length) out.push(current.join(" "));
    current = [];
    count = 0;
  };
  for (const p of paragraphs) {
    const words = p.split(" ");
    if (words.length > PASSAGE_WORDS) {
      end();
      // Even pieces, so no short tail ranks on its length alone.
      const size = Math.ceil(
        words.length / Math.ceil(words.length / PASSAGE_WORDS),
      );
      for (let i = 0; i < words.length; i += size)
        out.push(words.slice(i, i + size).join(" "));
      continue;
    }
    if (count + words.length > PASSAGE_WORDS) end();
    current.push(p);
    count += words.length;
  }
  end();
  // A short last passage joins the one before it.
  const last = out[out.length - 1];
  if (out.length > 1 && last && last.split(" ").length < 30)
    out.splice(-2, 2, `${out[out.length - 2]} ${last}`);
  return out;
}

/* ---------------------------------------------- the Docs page's heading ids */

/** Same as the client's `slug` (features/docs/markdown.tsx). */
export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** Same as the client's `plain`: inline Markdown as text. */
export function plain(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** A block of Markdown as one line of readable text. */
function prose(lines: string[]): string {
  return plain(
    lines
      .map((l) =>
        l
          .replace(/<[^>]+>/g, " ")
          .replace(/^\s*>\s?/, "")
          .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
          .replace(/^\s*\|?\s*:?-{3,}[-:|\s]*$/, "")
          .replace(/\s*\|\s*/g, " · ")
          .replace(/^ · | · $/g, ""),
      )
      .join(" "),
  );
}

/**
 * Sections of one document, split where the Docs page renders headings:
 * a `#` line outside a fenced block. Anchors repeat the page's numbering
 * (a repeated heading gets `-1`, `-2`); the first level-1 heading is the
 * page title and has no anchor.
 */
export function sectionsOf(markdown: string, title: string) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const seen = new Map<string, number>();
  const out: {
    heading: string;
    anchor: string | null;
    paragraphs: string[];
  }[] = [];
  let current = {
    heading: title,
    anchor: null as string | null,
    lines: [] as string[],
  };
  let titleSeen = false;
  let fenced = false;
  const flush = () => {
    const paragraphs: string[] = [];
    let block: string[] = [];
    const end = () => {
      const text = prose(block);
      if (text) paragraphs.push(text);
      block = [];
    };
    for (const l of current.lines) {
      if (!l.trim()) end();
      else block.push(l);
    }
    end();
    if (paragraphs.join(" ").length >= 40)
      out.push({
        heading: current.heading,
        anchor: current.anchor,
        paragraphs,
      });
  };
  for (const line of lines) {
    if (/^```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    const h = fenced ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (!h) {
      current.lines.push(line);
      continue;
    }
    flush();
    const text = h[2] ?? "";
    const heading = plain(text) || title;
    if ((h[1] ?? "").length === 1 && !titleSeen) {
      titleSeen = true;
      current = { heading: title, anchor: null, lines: [] };
      continue;
    }
    const base = slug(plain(text)) || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    current = { heading, anchor: n ? `${base}-${n}` : base, lines: [] };
  }
  flush();
  return out;
}

/* ------------------------------------------------------------- retrieval */

const STOP = new Set(
  "a an and are as at be been but by can could did do does doing for from had has have how i if in into is it its me my of on or our over should so than that the their them then there these they this those to too under up us was we were what when where which who whom why will with would you your about after before also any each just more most no not only other same some such very work works working happen happens say says said mean means explain describe tell know want need get way thing things please docs doc documentation spec specification".split(
    " ",
  ),
);

/** Lower-case words without stop words, crudely stemmed. */
export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)))
    .map(stem);
}

/** "refinance", "refinanced", "refinancing" and "refinances" meet. */
function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(ss|sh|ch|x)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss"))
    w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

const K1 = 1.2;
const B = 0.75;
/** Heading words count this many times. */
const HEADING_WEIGHT = 3;
/** The least BM25 score a section needs to be cited. */
export const MIN_SCORE = 3;
/** Characters per excerpt; three excerpts keep the prompt small. */
export const EXCERPT_CHARS = 480;

/** Up to `max` characters, cut at a sentence (else word) boundary. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (stop > max * 0.5) return cut.slice(0, stop + 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : max).trimEnd()}…`;
}

export class DocsIndex {
  private readonly df = new Map<string, number>();
  private readonly avg: number;

  constructor(private readonly passages: Passage[]) {
    let total = 0;
    for (const s of passages) {
      total += s.length;
      for (const t of s.terms.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = passages.length ? total / passages.length : 1;
  }

  /** Passages indexed. */
  get size() {
    return this.passages.length;
  }

  /** Documents with at least one section, by Docs page id. */
  get documents(): string[] {
    return [...new Set(this.passages.map((s) => s.doc))];
  }

  /** Builds the index from Markdown texts by path. */
  static fromTexts(texts: { path: string; title: string; text: string }[]) {
    const passages: Passage[] = [];
    for (const { path, title, text } of texts)
      for (const s of sectionsOf(text, title))
        for (const body of passagesOf(s.paragraphs)) {
          const counts = new Map<string, number>();
          const add = (t: string, w: number) =>
            counts.set(t, (counts.get(t) ?? 0) + w);
          for (const t of terms(s.heading)) add(t, HEADING_WEIGHT);
          for (const t of terms(body)) add(t, 1);
          let length = 0;
          for (const v of counts.values()) length += v;
          passages.push({
            doc: docId(path),
            title,
            heading: s.heading,
            anchor: s.anchor,
            text: body,
            terms: counts,
            length,
          });
        }
    return new DocsIndex(passages);
  }

  private idf(t: string) {
    const df = this.df.get(t) ?? 0;
    const n = this.passages.length;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  /**
   * Loads the listed documents from the repository. Unreadable files are
   * skipped; returns null when none can be read (the feature is then off).
   */
  static load(root: string, files = DOC_FILES): DocsIndex | null {
    const texts: { path: string; title: string; text: string }[] = [];
    for (const [path, title] of files) {
      try {
        texts.push({
          path,
          title,
          text: readFileSync(join(root, path), "utf8"),
        });
      } catch {
        // A missing document only narrows what can be cited.
      }
    }
    const index = DocsIndex.fromTexts(texts);
    return index.size ? index : null;
  }

  /**
   * The best sections for a question, strongest first: BM25 over passages,
   * weighted by the share of the question's (rarity-weighted) words a
   * passage holds, one passage per section.
   */
  search(question: string, limit = 3): DocSource[] {
    const q = [...new Set(terms(question))];
    if (!q.length) return [];
    const weight = new Map(q.map((t) => [t, this.idf(t)]));
    let all = 0;
    for (const w of weight.values()) all += w;
    const scored: { s: Passage; score: number }[] = [];
    for (const s of this.passages) {
      let score = 0;
      let held = 0;
      for (const t of q) {
        const tf = s.terms.get(t);
        if (!tf) continue;
        const idf = weight.get(t) ?? 0;
        held += idf;
        score +=
          (idf * tf * (K1 + 1)) /
          (tf + K1 * (1 - B + (B * s.length) / this.avg));
      }
      score *= 0.5 + (0.5 * held) / (all || 1);
      if (score >= MIN_SCORE) scored.push({ s, score });
    }
    scored.sort((a, b) => b.score - a.score);
    // One passage per section keeps the sources distinct.
    const picked: Passage[] = [];
    for (const { s } of scored) {
      if (picked.length >= limit) break;
      if (picked.some((p) => p.doc === s.doc && p.anchor === s.anchor))
        continue;
      picked.push(s);
    }
    return picked.map((s) => source(s, excerpt(s.text, q, weight)));
  }
}

/**
 * The passage from the sentence holding its rarest matching word: the part
 * of the text that answers, within EXCERPT_CHARS.
 */
function excerpt(
  text: string,
  q: string[],
  weight: Map<string, number>,
): string {
  const wanted = [...q].sort(
    (a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0),
  );
  let at = -1;
  for (const t of wanted) {
    for (const m of text.matchAll(/[A-Za-z0-9]+/g))
      if (stem(m[0].toLowerCase()) === t) {
        at = m.index ?? -1;
        break;
      }
    if (at >= 0) break;
  }
  let start = 0;
  if (at > 0) {
    const before = text.slice(0, at);
    const stop = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "));
    start = stop >= 0 ? stop + 2 : 0;
    // Keep some context when the sentence starts the window late.
    if (at - start > EXCERPT_CHARS / 2)
      start = before.lastIndexOf(" ", at - 80) + 1;
  }
  const from = text.slice(start);
  return start > 0
    ? clip(`…${from}`, EXCERPT_CHARS)
    : clip(from, EXCERPT_CHARS);
}

function source(s: Passage, text: string): DocSource {
  return {
    id: `doc:${s.doc}${s.anchor ? `#${s.anchor}` : ""}`,
    doc: s.doc,
    title: s.title,
    section: s.heading,
    anchor: s.anchor,
    path: `/docs?doc=${encodeURIComponent(s.doc)}${s.anchor ? `#${s.anchor}` : ""}`,
    excerpt: text,
  };
}

/** Numbers written in cited excerpts, so the numeric check accepts them. */
export function docNumbers(sources: DocSource[]) {
  return sources.flatMap((s) =>
    (
      `${s.title} ${s.section} ${s.excerpt}`.match(
        /\d+(?:,\d{3})*(?:\.\d+)?/g,
      ) ?? []
    ).map((value, i) => ({
      id: `${s.id}~${i}`,
      label: s.section,
      value: value.replace(/,/g, ""),
      unit: "count" as const,
    })),
  );
}
