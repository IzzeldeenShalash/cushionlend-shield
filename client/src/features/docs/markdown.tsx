import type { ReactNode } from "react";
import { ScrollRegion } from "../../components/ui/primitives";

/**
 * A small Markdown renderer for the repository's own documents: headings,
 * paragraphs, lists, tables, quotes, code and inline emphasis and links. It
 * builds React elements only (never raw HTML), so a document cannot inject
 * markup into the page.
 */

export type LinkTarget =
  | { kind: "doc"; id: string; anchor: string | null }
  | { kind: "external"; href: string }
  | { kind: "anchor"; anchor: string }
  | { kind: "file"; path: string };

export type Resolve = (href: string) => LinkTarget;

export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** Plain text of inline Markdown (for summaries and heading ids). */
export function plain(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

type Ctx = {
  resolve: Resolve;
  onDoc: (id: string, anchor: string | null) => void;
  onAnchor: (anchor: string) => void;
};

const INLINE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))|((?:^|(?<=[\s(]))[*_][^*_\s][^*_]*[*_](?=[\s.,;:)!?]|$))/g;

function inline(text: string, ctx: Ctx, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const token = m[0];
    const k = `${key}-${n++}`;
    if (m[1]) {
      out.push(
        <code
          key={k}
          className="rounded-[5px] bg-[color:var(--tc-f6dbe2)]/70 px-[4px] py-[1px] text-[0.9em] break-words text-[color:var(--tc-7a0f2a)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (m[2]) {
      out.push(
        <strong key={k} className="font-semibold">
          {inline(token.slice(2, -2), ctx, k)}
        </strong>,
      );
    } else if (m[3]) {
      const close = token.indexOf("](");
      const label = token.slice(1, close);
      const href = token.slice(close + 2, -1);
      out.push(
        <DocLink key={k} label={inline(label, ctx, k)} href={href} ctx={ctx} />,
      );
    } else {
      out.push(<em key={k}>{inline(token.slice(1, -1), ctx, k)}</em>);
    }
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const LINK =
  "font-medium text-[color:var(--tc-b3123a)] underline underline-offset-2";

function DocLink({
  label,
  href,
  ctx,
}: {
  label: ReactNode;
  href: string;
  ctx: Ctx;
}) {
  const target = ctx.resolve(href);
  if (target.kind === "external")
    return (
      <a href={target.href} target="_blank" rel="noreferrer" className={LINK}>
        {label}
      </a>
    );
  if (target.kind === "doc")
    return (
      <a
        href={`/docs?doc=${encodeURIComponent(target.id)}`}
        data-doc-link={target.id}
        className={LINK}
        onClick={(e) => {
          e.preventDefault();
          ctx.onDoc(target.id, target.anchor);
        }}
      >
        {label}
      </a>
    );
  if (target.kind === "anchor")
    return (
      <a
        href={`#${target.anchor}`}
        className={LINK}
        onClick={(e) => {
          e.preventDefault();
          ctx.onAnchor(target.anchor);
        }}
      >
        {label}
      </a>
    );
  // A repository file that is not a page here (evidence, JSON, sources).
  return (
    <span
      title={target.path}
      className="font-medium text-[color:var(--tc-5c0a1c)]"
    >
      {label}
    </span>
  );
}

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; text: string }
  | { t: "quote"; text: string }
  | { t: "list"; ordered: boolean; items: { depth: number; text: string }[] }
  | { t: "table"; head: string[]; rows: string[][] };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, "|"));

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

const tagOnly = (line: string) =>
  /^(<\/?[a-zA-Z][^<>]*>\s*)+$/.test(line.trim());

export function parse(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const startsBlock = (l: string) =>
    /^(#{1,6})\s/.test(l) ||
    /^```/.test(l) ||
    /^>\s?/.test(l) ||
    LIST.test(l) ||
    /^\s*\|/.test(l);
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (h) {
      blocks.push({ t: "h", level: h[1]?.length ?? 1, text: h[2] ?? "" });
      i++;
      continue;
    }
    if (/^```/.test(line)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i] ?? ""))
        body.push(lines[i++] ?? "");
      i++;
      blocks.push({ t: "code", text: body.join("\n") });
      continue;
    }
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i] ?? ""))
        rows.push(cells(lines[i++] ?? ""));
      blocks.push({ t: "table", head, rows });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? ""))
        body.push((lines[i++] ?? "").replace(/^>\s?/, ""));
      blocks.push({ t: "quote", text: body.join(" ") });
      continue;
    }
    const li = LIST.exec(line);
    if (li) {
      const ordered = /\d/.test(li[2] ?? "");
      const items: { depth: number; text: string }[] = [];
      while (i < lines.length) {
        const l = lines[i] ?? "";
        const m = LIST.exec(l);
        if (m) {
          items.push({
            depth: Math.min(3, Math.floor((m[1]?.length ?? 0) / 2)),
            text: m[3] ?? "",
          });
          i++;
        } else if (l.trim() && /^\s+/.test(l) && items.length) {
          const lastItem = items[items.length - 1];
          if (lastItem) lastItem.text += ` ${l.trim()}`;
          i++;
        } else break;
      }
      blocks.push({ t: "list", ordered, items });
      continue;
    }
    // Lines that hold only HTML tags (a centring <div>, an <a id> anchor)
    // are layout for other renderers, never text.
    if (tagOnly(lines[i] ?? "")) {
      i++;
      continue;
    }
    const body: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !startsBlock(lines[i] ?? "") &&
      !tagOnly(lines[i] ?? "")
    )
      body.push((lines[i++] ?? "").trim());
    if (!body.length) body.push((lines[i++] ?? "").trim());
    blocks.push({ t: "p", text: body.join(" ") });
  }
  return blocks;
}

const HEADING = [
  "",
  "mt-[22px] text-[22px] leading-[28px] font-bold text-[color:var(--tc-5c0a1c)]",
  "mt-[20px] text-[19px] leading-[25px] font-bold text-[color:var(--tc-5c0a1c)]",
  "mt-[16px] text-[16.5px] leading-[22px] font-bold text-[color:var(--tc-2a0d14)]",
  "mt-[14px] text-[15px] font-semibold text-[color:var(--tc-2a0d14)]",
  "mt-[12px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]",
  "mt-[12px] text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]",
];

export function Markdown({
  blocks,
  resolve,
  onDoc,
  onAnchor,
}: {
  blocks: Block[];
  resolve: Resolve;
  onDoc: (id: string, anchor: string | null) => void;
  onAnchor: (anchor: string) => void;
}) {
  const ctx: Ctx = { resolve, onDoc, onAnchor };
  const seen = new Map<string, number>();
  const idFor = (text: string) => {
    const base = slug(plain(text)) || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
  return (
    <div className="text-[14.5px] leading-[22px] text-[color:var(--tc-2a1218)]">
      {blocks.map((b, k) => {
        const key = `b${k}`;
        switch (b.t) {
          case "h": {
            const Tag = `h${Math.min(6, b.level + 1)}` as "h3";
            return (
              <Tag
                key={key}
                id={`doc-${idFor(b.text)}`}
                className={`scroll-mt-[12px] ${HEADING[b.level] ?? HEADING[4]}`}
              >
                {inline(b.text, ctx, key)}
              </Tag>
            );
          }
          case "p":
            return (
              <p key={key} className="mt-[8px] break-words">
                {inline(b.text, ctx, key)}
              </p>
            );
          case "quote":
            return (
              <blockquote
                key={key}
                className="mt-[10px] border-l-[3px] border-[color:var(--tc-e0164a)]/60 pl-[12px] text-[color:var(--tc-4a3a41)]"
              >
                {inline(b.text, ctx, key)}
              </blockquote>
            );
          case "code":
            return (
              <pre
                key={key}
                className="mt-[10px] rounded-[12px] bg-[color:var(--tc-2a0d14)]/90 px-[14px] py-[10px] font-mono text-[13px] leading-[19px] break-words whitespace-pre-wrap text-[color:var(--tc-ffe4ec)]"
              >
                {b.text}
              </pre>
            );
          case "list": {
            const List = b.ordered ? "ol" : "ul";
            return (
              <List
                key={key}
                className={`mt-[8px] flex flex-col gap-[3px] pl-[20px] ${b.ordered ? "list-decimal" : "list-disc"}`}
              >
                {b.items.map((it, j) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: items are positional
                    key={j}
                    className="break-words marker:text-[color:var(--tc-c4142f)]"
                    style={{ marginLeft: `${it.depth * 18}px` }}
                  >
                    {inline(it.text, ctx, `${key}-${j}`)}
                  </li>
                ))}
              </List>
            );
          }
          case "table":
            return (
              <ScrollRegion
                key={key}
                label={`Table: ${plain(b.head.join(", "))}`}
                className="mt-[10px] overflow-x-auto rounded-[12px] bg-white/55"
              >
                <table className="w-full min-w-[420px] text-[13.5px] leading-[19px]">
                  <thead>
                    <tr className="border-b border-[color:var(--tc-e9c9d2)] text-left">
                      {b.head.map((c, j) => (
                        <th
                          // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                          key={j}
                          scope="col"
                          className="px-[10px] py-[7px] font-semibold text-[color:var(--tc-5c0a1c)]"
                        >
                          {inline(c, ctx, `${key}-h${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr
                        // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                        key={j}
                        className="border-b border-[color:var(--tc-f1dde3)] last:border-0 align-top"
                      >
                        {r.map((c, x) => (
                          <td
                            // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                            key={x}
                            className="px-[10px] py-[6px] break-words"
                          >
                            {inline(c, ctx, `${key}-${j}-${x}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            );
        }
        return null;
      })}
    </div>
  );
}
