import docsIndex, { type DocCategory, type DocEntry } from "virtual:docs-index";
import {
  ArrowRight,
  ArrowUpDown,
  BookOpen,
  Box,
  CalendarDays,
  CircleCheck,
  Clock,
  CodeXml,
  Download,
  ExternalLink,
  FileText,
  Filter,
  Landmark,
  Layers,
  Link2,
  type LucideIcon,
  Puzzle,
  Rocket,
  Search,
  Shield,
  ShieldCheck,
  Star,
} from "lucide-react";
import {
  type MutableRefObject,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import heroArt from "../../assets/dashboard/docs-hero.webp";
import cardArt from "../../assets/dashboard/lend-hero.webp";
import { ScrollRegion, Skeleton } from "../../components/ui/primitives";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/preferences";
import { DAY, Panel, StatCard } from "../dashboard/parts";
import { type LinkTarget, Markdown, parse, plain } from "./markdown";

/**
 * Documentation (design/docs-reference.png): the repository's own documents,
 * indexed at build time with their last commit dates and read in place.
 */

/** The documents are static files beside the app (client/build/docs-index.mjs). */
const load = async (doc: DocEntry) => {
  const res = await fetch(`/docs-files/${doc.path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
};

const DOCS = docsIndex.docs;
const BY_PATH = new Map(DOCS.map((d) => [d.path.toLowerCase(), d]));
const BY_ID = new Map(DOCS.map((d) => [d.id, d]));
const FIRST = DOCS[0] as DocEntry;

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const fmt = (iso: string | null) => (iso ? dateFmt.format(new Date(iso)) : "—");

/* ---------------------------------------------------------------- pieces */

const TONE: Record<DocCategory, string> = {
  Guide: "bg-[color:var(--tc-fbd9e3)] text-[color:var(--tc-a3112e)]",
  Technical: "bg-[#eee0fb] text-[#55248f]",
  API: "bg-[#d5f2db] text-[#17702f]",
  Compliance: "bg-[#fdebc9] text-[#8a5200]",
  Governance: "bg-[#eadcf7] text-[#5b2a86]",
};
const ICON: Record<DocCategory, LucideIcon> = {
  Guide: FileText,
  Technical: Box,
  API: CodeXml,
  Compliance: ShieldCheck,
  Governance: Landmark,
};

function Pill({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[24px] items-center justify-center rounded-[9px] px-[11px] text-[13.5px] leading-none font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Head({
  id,
  icon: Icon,
  children,
}: {
  id: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <h2
      id={id}
      className="flex min-w-0 items-center gap-[10px] text-[20px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
    >
      {Icon ? (
        <Icon
          aria-hidden="true"
          strokeWidth={1.9}
          className="size-[25px] shrink-0 text-[color:var(--tc-c4142f)]"
        />
      ) : null}
      {children}
    </h2>
  );
}

/* ----------------------------------------------------------------- tabs */

const TABS: { id: DocCategory | "all"; label: string; icon?: LucideIcon }[] = [
  { id: "all", label: "All Documents" },
  { id: "Guide", label: "User Guides", icon: BookOpen },
  { id: "Technical", label: "Technical Specs", icon: Layers },
  { id: "API", label: "API Docs", icon: CodeXml },
  { id: "Governance", label: "Governance", icon: Landmark },
  { id: "Compliance", label: "Legal & Compliance", icon: Shield },
];

type SortKey = "title" | "category" | "updated";

/* ------------------------------------------------------------- the page */

export default function DocsPage() {
  const [params, setParams] = useSearchParams();
  const current = BY_ID.get(params.get("doc") ?? "") ?? FIRST;
  const [tab, setTab] = useState<DocCategory | "all">("all");
  const [query, setQuery] = useState("");
  // null: the curated order of the index, overview first.
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const now = Date.now();
  const recent = (d: DocEntry) => now - Date.parse(d.updated) < 30 * DAY;
  const count = (c: DocCategory) => DOCS.filter((d) => d.category === c);
  const latest = DOCS.reduce(
    (a, d) => (Date.parse(d.updated) > Date.parse(a.updated) ? d : a),
    FIRST,
  );
  const { paths, described } = docsIndex.api;
  const coverage = paths ? Math.floor((100 * described) / paths) : 0;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DOCS.filter(
      (d) =>
        (tab === "all" || d.category === tab) &&
        (!q ||
          d.title.toLowerCase().includes(q) ||
          d.path.toLowerCase().includes(q)),
    ).sort((a, b) => {
      if (!sort) return DOCS.indexOf(a) - DOCS.indexOf(b);
      const v =
        sort.key === "updated"
          ? Date.parse(a.updated) - Date.parse(b.updated)
          : a[sort.key].localeCompare(b[sort.key]);
      return v * sort.dir || a.title.localeCompare(b.title);
    });
  }, [tab, query, sort]);

  const open = (id: string, anchor: string | null = null) => {
    setParams(id === FIRST.id ? {} : { doc: id }, { preventScrollReset: true });
    pending.current = anchor;
  };
  const pending = useRef<string | null>(null);
  // A link to a section (`/docs?doc=<id>#<heading id>`, as the assistant
  // cites them) opens the document at that heading.
  const { hash } = useLocation();
  const shown = useRef(current.id);
  useEffect(() => {
    const same = shown.current === current.id;
    shown.current = current.id;
    const anchor = decodeURIComponent(hash.replace(/^#/, ""));
    if (!/^[a-z0-9-]{1,120}$/.test(anchor)) return;
    // The same document already on screen scrolls now; another one scrolls
    // once its text has loaded.
    if (same && document.getElementById(`doc-${anchor}`)) scrollTo(anchor);
    else pending.current = anchor;
  }, [hash, current.id]);

  const stat = "px-[16px] pt-[12px] 2xl:h-[130px]";
  const plus = (n: number) => (
    <Pill className="bg-[#d5f2db] text-[#17702f]">
      +{n}
      <span className="sr-only"> updated in 30 days</span>
    </Pill>
  );
  return (
    <div className="flex flex-col">
      <div className="grid gap-x-[16px] 2xl:grid-cols-[1040fr_316fr]">
        <div className="min-w-0">
          <header className="pt-[14px]">
            <h1 className="flex items-center gap-[14px] text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)]">
              Documentation
              <FileText
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[32px] text-[color:var(--tc-c4142f)]"
              />
            </h1>
            <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
              Protocol docs, guides, APIs, and technical references for
              integration, operation, and governance.
            </p>
          </header>
          <div className="stat-grid mt-[14px] grid gap-[19px] sm:grid-cols-2 2xl:grid-cols-[236fr_150fr_172fr_166fr_232fr] lg:grid-cols-6 five-tiles">
            <StatCard
              icon={Layers}
              label="Total Documents"
              variant="activity"
              className={stat}
              compact
              wide
              unit={null}
              loading={false}
              value={String(DOCS.length)}
              sub={
                <span>
                  <span className="font-bold text-[#1b6e31]">
                    +{DOCS.filter(recent).length}
                  </span>{" "}
                  updated in 30 days
                </span>
              }
            />
            <StatCard
              icon={BookOpen}
              label="Guides"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={String(count("Guide").length)}
              sub={plus(count("Guide").filter(recent).length)}
            />
            <StatCard
              icon={CodeXml}
              label="API References"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={String(count("API").length)}
              sub={plus(count("API").filter(recent).length)}
            />
            <StatCard
              icon={Box}
              label="Protocol Specs"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={String(count("Technical").length)}
              sub={plus(count("Technical").filter(recent).length)}
            />
            <StatCard
              icon={Clock}
              label="Last Updated"
              variant="activity"
              className={stat}
              compact
              unit={null}
              loading={false}
              value={fmt(latest.updated)}
              sub={
                <Pill className="bg-[#d5f2db] text-[#17702f]">
                  {coverage === 100 ? "Up to date" : "Needs review"}
                </Pill>
              }
            />
          </div>
        </div>
        <div aria-hidden="true" className="relative hidden 2xl:block">
          <img
            src={heroArt}
            alt=""
            className="absolute -top-[30px] right-[10px] h-[290px] w-[336px] max-w-none object-contain"
          />
        </div>
      </div>

      <nav
        aria-label="Document categories"
        className="mt-[17px] flex max-w-full flex-wrap gap-[10px] pb-[2px] 2xl:flex-nowrap 2xl:gap-[12px]"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative flex h-[38px] shrink-0 items-center gap-[10px] rounded-[16px] px-[22px] text-[15px] font-medium whitespace-nowrap shadow-[0_3px_12px_color-mix(in_oklab,var(--tc-a0143c)_8%,transparent)]",
              tab === t.id
                ? "dash-accent px-[34px] text-white"
                : "dash-glass text-[color:var(--tc-1e0a10)] hover:bg-white/80",
            )}
          >
            {t.icon && tab !== t.id ? (
              <t.icon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[22px] text-[color:var(--tc-c4142f)]"
              />
            ) : null}
            {t.label}
          </button>
        ))}
      </nav>

      <div className="mt-[16px] grid gap-[16px] 2xl:grid-cols-[413fr_589fr_340fr]">
        <DocumentList
          rows={rows}
          current={current}
          tab={tab}
          setTab={setTab}
          query={query}
          setQuery={setQuery}
          sort={sort}
          setSort={setSort}
          open={open}
        />
        <Viewer doc={current} open={open} pending={pending} />
        <div className="flex min-w-0 flex-col gap-[15px]">
          <QuickLinks open={open} />
          <Versions open={open} />
          <Panel
            aria-labelledby="docs-status-title"
            data-testid="docs-status"
            className="px-[18px] pt-[16px] pb-[16px] 2xl:h-[136px]"
          >
            <Head id="docs-status-title">Documentation Status</Head>
            <div className="mt-[14px] flex items-center justify-between gap-[10px]">
              <span
                className={cn(
                  "inline-flex h-[42px] items-center gap-[10px] rounded-[14px] px-[16px] text-[17px] font-medium",
                  coverage === 100
                    ? "bg-[#d5f2db] text-[#17702f]"
                    : "bg-[#fdebc9] text-[#8a5200]",
                )}
              >
                <CircleCheck
                  aria-hidden="true"
                  strokeWidth={2.2}
                  className="size-[24px]"
                />
                {coverage === 100 ? "Up to date" : "Gaps found"}
              </span>
              <span
                className="text-right"
                title={`${described} of ${paths} API paths described in the API guide`}
              >
                <span className="figures block text-[26px] leading-[30px] font-bold text-[color:var(--tc-1e0a10)]">
                  {coverage}%
                </span>
                <span className="text-[14px] text-[color:var(--tc-2a1218)]">
                  API Coverage
                </span>
              </span>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- the list */

function DocumentList({
  rows,
  current,
  tab,
  setTab,
  query,
  setQuery,
  sort,
  setSort,
  open,
}: {
  rows: DocEntry[];
  current: DocEntry;
  tab: DocCategory | "all";
  setTab: (t: DocCategory | "all") => void;
  query: string;
  setQuery: (q: string) => void;
  sort: { key: SortKey; dir: 1 | -1 } | null;
  setSort: (s: { key: SortKey; dir: 1 | -1 }) => void;
  open: (id: string) => void;
}) {
  const header = (key: SortKey, label: string, className = "") => (
    <th
      scope="col"
      aria-sort={
        sort?.key === key
          ? sort.dir === 1
            ? "ascending"
            : "descending"
          : undefined
      }
      className={cn("pb-[6px] font-medium", className)}
    >
      <button
        type="button"
        onClick={() =>
          setSort({
            key,
            dir:
              sort?.key === key
                ? sort.dir === 1
                  ? -1
                  : 1
                : key === "updated"
                  ? -1
                  : 1,
          })
        }
        className="inline-flex items-center gap-[4px] hover:text-[color:var(--tc-c4142f)]"
      >
        {label}
        <ArrowUpDown aria-hidden="true" className="size-[13px]" />
      </button>
    </th>
  );
  return (
    <Panel
      aria-labelledby="docs-list-title"
      className="flex min-w-0 flex-col px-[14px] pt-[14px] pb-[10px] 2xl:h-[556px]"
    >
      <Head id="docs-list-title">
        Documents <span className="font-semibold">({DOCS.length})</span>
      </Head>
      <div className="mt-[12px] flex gap-[10px]">
        <label className="flex h-[36px] min-w-0 flex-1 items-center gap-[6px] rounded-[12px] bg-white/80 px-[9px] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]">
          <Search
            aria-hidden="true"
            strokeWidth={2}
            className="size-[18px] shrink-0 text-[color:var(--tc-c4142f)]"
          />
          <span className="sr-only">Search documents</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documents..."
            className="min-w-0 flex-1 bg-transparent text-[14px] text-[color:var(--tc-1e0a10)] outline-none placeholder:text-[color:var(--tc-3a2a31)]"
          />
        </label>
        <label className="relative flex h-[36px] shrink-0 items-center gap-[4px] rounded-[12px] bg-white/80 pr-[4px] pl-[8px] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_6%,transparent)]">
          <Filter
            aria-hidden="true"
            strokeWidth={2}
            className="size-[17px] text-[color:var(--tc-1e0a10)]"
          />
          <span className="sr-only">Category</span>
          <select
            value={tab}
            onChange={(e) => setTab(e.target.value as DocCategory | "all")}
            className="bg-transparent text-[14px] font-medium text-[color:var(--tc-1e0a10)] outline-none"
          >
            <option value="all">All Categories</option>
            {TABS.slice(1).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ScrollRegion
        label="Documents"
        className="mt-[12px] max-h-[440px] min-h-0 flex-1 overflow-y-auto 2xl:max-h-none"
      >
        <table
          className="w-full table-fixed text-[14px] text-[color:var(--tc-1e0a10)]"
          data-testid="docs-list"
        >
          <colgroup>
            <col />
            <col className="w-[90px]" />
            <col className="w-[100px]" />
          </colgroup>
          <thead className="text-left text-[13.5px]">
            <tr>
              {header("title", "Title", "pl-[8px]")}
              {header("category", "Category", "text-center")}
              {header("updated", "Updated", "pr-[10px] text-right")}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const Icon = ICON[d.category];
              const selected = d.id === current.id;
              return (
                <tr
                  key={d.id}
                  data-doc={d.id}
                  aria-current={selected ? "true" : undefined}
                  className={cn(
                    "h-[40px]",
                    selected &&
                      "bg-[color:var(--tc-fbd3de)]/80 [&>td:first-child]:rounded-l-[10px] [&>td:last-child]:rounded-r-[10px]",
                  )}
                >
                  <td className="pl-[8px]">
                    <button
                      type="button"
                      title={d.title}
                      onClick={() => open(d.id)}
                      className="flex w-full items-center gap-[9px] text-left font-medium hover:text-[color:var(--tc-c4142f)]"
                    >
                      <Icon
                        aria-hidden="true"
                        strokeWidth={1.9}
                        className="size-[19px] shrink-0 text-[color:var(--tc-c4142f)]"
                      />
                      <span className="truncate">{d.title}</span>
                    </button>
                  </td>
                  <td className="text-center">
                    <Pill className={cn("w-[80px] px-0", TONE[d.category])}>
                      {d.category}
                    </Pill>
                  </td>
                  <td className="pr-[10px] text-right text-[13px] whitespace-nowrap text-[color:var(--tc-2a1218)]">
                    {fmt(d.updated)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length ? null : (
          <p className="px-[8px] py-[16px] text-[14px] text-[color:var(--tc-3a2a31)]">
            No documents match.
          </p>
        )}
      </ScrollRegion>
    </Panel>
  );
}

/* ------------------------------------------------------------- the viewer */

const FAVORITES = "shield.docs.favorites";

function useFavorite(id: string) {
  const read = () => {
    try {
      return new Set<string>(
        JSON.parse(localStorage.getItem(FAVORITES) ?? "[]"),
      );
    } catch {
      return new Set<string>();
    }
  };
  const [all, setAll] = useState(read);
  const toggle = () => {
    const next = read();
    if (next.has(id)) next.delete(id);
    else next.add(id);
    localStorage.setItem(FAVORITES, JSON.stringify([...next]));
    setAll(next);
  };
  return [all.has(id), toggle] as const;
}

function resolver(doc: DocEntry) {
  const base = doc.path.split("/").slice(0, -1);
  return (href: string): LinkTarget => {
    if (/^[a-z]+:/i.test(href)) return { kind: "external", href };
    const [path = "", anchor = null] = href.split("#") as [string, string?];
    if (!path) return { kind: "anchor", anchor: anchor ?? "" };
    const parts = [...base];
    for (const seg of path.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg && seg !== ".") parts.push(seg);
    }
    const full = parts.join("/");
    const target =
      BY_PATH.get(full.toLowerCase()) ??
      BY_PATH.get(`${full}/README.md`.toLowerCase());
    return target
      ? { kind: "doc", id: target.id, anchor: anchor ?? null }
      : { kind: "file", path: full };
  };
}

const body = () => document.getElementById("doc-body");
const scrollTo = (anchor: string) => {
  body()
    ?.querySelector(`#doc-${CSS.escape(anchor)}`)
    ?.scrollIntoView({
      block: "start",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
};

function Viewer({
  doc,
  open,
  pending,
}: {
  doc: DocEntry;
  open: (id: string, anchor: string | null) => void;
  pending: MutableRefObject<string | null>;
}) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [favorite, toggle] = useFavorite(doc.id);
  useEffect(() => {
    let live = true;
    setText(null);
    setFailed(false);
    load(doc).then(
      (t) => live && setText(t),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [doc]);
  const { hero, blocks } = useMemo(() => {
    const all = text ? parse(text) : [];
    const h1 = all.findIndex((b) => b.t === "h" && b.level === 1);
    const rest = h1 >= 0 ? all.filter((_, i) => i !== h1) : all;
    const p = rest.findIndex((b) => b.t === "p");
    const first = p >= 0 && p < 2 ? rest[p] : undefined;
    return {
      hero: first?.t === "p" ? plain(first.text) : null,
      blocks: first ? rest.filter((b) => b !== first) : rest,
    };
  }, [text]);
  useEffect(() => {
    if (!text) return;
    const anchor = pending.current;
    pending.current = null;
    if (anchor) scrollTo(anchor);
    else body()?.scrollTo({ top: 0 });
  }, [text, pending]);
  const blob = () =>
    URL.createObjectURL(
      new Blob([text ?? ""], { type: "text/markdown;charset=utf-8" }),
    );
  const fileName = doc.path.replace(/\//g, "-");
  const minutes = Math.max(1, Math.round(doc.words / 220));
  const [first, ...restTitle] = doc.title.split(" ");
  const action =
    "grid size-[34px] place-items-center rounded-[10px] text-[color:var(--tc-1e0a10)] hover:bg-white/80 disabled:opacity-40";
  return (
    <Panel
      aria-labelledby="doc-title"
      data-testid="doc-viewer"
      data-doc={doc.id}
      className="flex min-w-0 flex-col px-[18px] pt-[14px] pb-[12px] 2xl:h-[556px]"
    >
      <div className="flex items-start justify-between gap-[10px]">
        <Head id="doc-title" icon={FileText}>
          {doc.title}
        </Head>
        <div className="flex shrink-0 gap-[4px]">
          <button
            type="button"
            aria-label={`Download ${doc.title}`}
            disabled={!text}
            onClick={() => {
              const url = blob();
              const a = document.createElement("a");
              a.href = url;
              a.download = fileName;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className={action}
          >
            <Download
              aria-hidden="true"
              strokeWidth={2}
              className="size-[20px]"
            />
          </button>
          <button
            type="button"
            aria-label={`Open ${doc.title} in a new tab`}
            disabled={!text}
            onClick={() => {
              const url = blob();
              window.open(url, "_blank", "noopener");
              setTimeout(() => URL.revokeObjectURL(url), 60_000);
            }}
            className={action}
          >
            <ExternalLink
              aria-hidden="true"
              strokeWidth={2}
              className="size-[20px]"
            />
          </button>
          <button
            type="button"
            aria-label="Save to favorites"
            aria-pressed={favorite}
            onClick={toggle}
            className={action}
          >
            <Star
              aria-hidden="true"
              strokeWidth={2}
              className={cn(
                "size-[21px] text-[color:var(--tc-c4142f)]",
                favorite && "fill-[color:var(--tc-c4142f)]",
              )}
            />
          </button>
        </div>
      </div>
      <div className="mt-[10px] flex flex-wrap items-center gap-x-[12px] gap-y-[6px] text-[14px] text-[color:var(--tc-1e0a10)]">
        <Pill className={TONE[doc.category]}>{doc.category}</Pill>
        <Pill className="bg-white/80 text-[color:var(--tc-1e0a10)]">
          Protocol v1
        </Pill>
        <span className="inline-flex items-center gap-[6px]">
          <CalendarDays
            aria-hidden="true"
            strokeWidth={1.9}
            className="size-[18px]"
          />
          Updated {fmt(doc.updated)}
        </span>
        <span className="inline-flex items-center gap-[6px]">
          <Clock aria-hidden="true" strokeWidth={1.9} className="size-[18px]" />
          ~{minutes} min read
        </span>
      </div>
      <ScrollRegion
        id="doc-body"
        label={`${doc.title} document`}
        className="mt-[12px] max-h-[640px] min-h-0 flex-1 overflow-y-auto pr-[8px] 2xl:max-h-none"
      >
        {failed ? (
          <p className="py-[16px] text-[14px] text-[color:var(--tc-a3112e)]">
            This document could not be loaded.
          </p>
        ) : text === null ? (
          <div role="status" className="flex flex-col gap-[10px]">
            <span className="sr-only">Loading {doc.title}</span>
            <Skeleton className="h-[150px]" />
            <Skeleton className="h-[90px]" />
          </div>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(110deg,#fff1f5_0%,#fbd3de_55%,#f7a9bd_100%)] px-[20px] py-[18px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.7)]">
              <img
                src={cardArt}
                alt=""
                className="pointer-events-none absolute top-1/2 right-[-6px] hidden h-[160px] w-[230px] -translate-y-1/2 object-contain sm:block"
              />
              <p className="relative text-[26px] leading-[30px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)] sm:max-w-[62%]">
                {doc.id === FIRST.id ? "CushionLend" : first}
                <br />
                {doc.id === FIRST.id ? doc.title : restTitle.join(" ") || " "}
              </p>
              {hero ? (
                <p
                  className="relative mt-[10px] line-clamp-4 text-[14px] leading-[19px] text-[color:var(--tc-2a1218)] sm:max-w-[58%]"
                  data-testid="doc-summary"
                >
                  {hero}
                </p>
              ) : null}
            </div>
            <Markdown
              blocks={blocks}
              resolve={resolver(doc)}
              onDoc={(id, anchor) => open(id, anchor)}
              onAnchor={scrollTo}
            />
          </>
        )}
      </ScrollRegion>
    </Panel>
  );
}

/* ------------------------------------------------------------ side panels */

function QuickLinks({ open }: { open: (id: string) => void }) {
  const links: {
    label: string;
    icon: LucideIcon;
    doc?: string;
    to?: string;
  }[] = [
    { label: "Getting Started", icon: Rocket, doc: "docs" },
    {
      label: "Integration Guide",
      icon: Puzzle,
      doc: "spec/library_integration",
    },
    { label: "API Reference", icon: CodeXml, doc: "docs/api" },
    { label: "Smart Contracts", icon: Box, doc: "spec/protocol_spec" },
    { label: "Security Reports", icon: Shield, to: "/app/security" },
  ];
  const row =
    "flex h-[28px] w-full items-center gap-[12px] rounded-[8px] px-[4px] text-[14.5px] text-[color:var(--tc-1e0a10)] hover:bg-white/70";
  return (
    <Panel
      aria-labelledby="docs-links-title"
      className="px-[16px] pt-[12px] pb-[10px] 2xl:h-[190px]"
    >
      <Head id="docs-links-title" icon={Link2}>
        Quick Links
      </Head>
      <ul className="mt-[6px] flex flex-col" data-testid="docs-links">
        {links.map((l) => {
          const inner = (
            <>
              <l.icon
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[19px] shrink-0 text-[color:var(--tc-c4142f)]"
              />
              <span className="flex-1 text-left">{l.label}</span>
              <ExternalLink
                aria-hidden="true"
                strokeWidth={1.9}
                className="size-[16px] text-[color:var(--tc-2a1218)]"
              />
            </>
          );
          return (
            <li key={l.label}>
              {l.to ? (
                <Link to={l.to} className={row}>
                  {inner}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => l.doc && open(l.doc)}
                  className={row}
                >
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Versions({ open }: { open: (id: string) => void }) {
  const commits = docsIndex.commits.slice(0, 5);
  return (
    <Panel
      aria-labelledby="docs-versions-title"
      className="px-[16px] pt-[14px] pb-[12px] 2xl:h-[202px]"
    >
      <div className="flex items-start justify-between gap-[10px]">
        <Head id="docs-versions-title" icon={Layers}>
          Versions
        </Head>
        <button
          type="button"
          aria-label="View All: the release process"
          onClick={() => open("spec/release")}
          className="inline-flex shrink-0 items-center gap-[5px] rounded-[10px] bg-white/80 px-[11px] py-[3px] text-[14px] font-semibold text-[color:var(--tc-c4142f)] shadow-[0_2px_8px_color-mix(in_oklab,var(--tc-a0143c)_10%,transparent)] hover:bg-[color:var(--tc-a3112e)] hover:text-white"
        >
          View All
          <ArrowRight
            aria-hidden="true"
            strokeWidth={2.2}
            className="size-[15px]"
          />
        </button>
      </div>
      <ul className="mt-[8px] flex flex-col" data-testid="docs-versions">
        {commits.map((s, i) => (
          <li
            key={s.commit}
            title={s.subject}
            className={cn(
              "flex h-[29px] items-center gap-[12px] rounded-[9px] px-[8px] text-[14.5px] text-[color:var(--tc-1e0a10)]",
              i === 0 && "bg-[#d5f2db]",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-[16px] place-items-center rounded-full border-2",
                i === 0 ? "border-[#1f8a3c]" : "border-[#8a7c82]",
              )}
            >
              {i === 0 ? (
                <span className="size-[6px] rounded-full bg-[#1f8a3c]" />
              ) : null}
            </span>
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold">{s.subject}</span>
              {i === 0 ? (
                <span className="text-[13px] text-[#17702f]"> (Current)</span>
              ) : null}
            </span>
            <code className="figures">{s.commit}</code>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
