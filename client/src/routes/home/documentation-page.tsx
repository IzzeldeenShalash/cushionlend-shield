import docsIndex, { type DocCategory } from "virtual:docs-index";
import {
  ArrowRight,
  BookOpen,
  CircleCheck,
  Code,
  FileText,
  GitCommitHorizontal,
} from "lucide-react";
import { Link } from "react-router";
import art from "../../assets/dashboard/docs-hero.webp";
import {
  accentButton,
  CATEGORY_ICON,
  Card,
  CardTitle,
  dateFmt,
  HERO_TILES,
  HomeFrame,
  n,
  outlineButton,
  PageHero,
  SectionHead,
} from "./shared";

/**
 * Documentation: the documents the build publishes from the repository, by
 * category, with their reading time, and the latest commits.
 */

const CATEGORIES: { id: DocCategory; body: string }[] = [
  { id: "Guide", body: "Run, configure and use the protocol." },
  { id: "Technical", body: "How the protocol and its code work." },
  { id: "API", body: "The interfaces integrators read and call." },
  { id: "Compliance", body: "Threats, limits, provenance and quality." },
  { id: "Governance", body: "Decisions and releases." },
];

const docLink = (id: string) => `/docs?doc=${encodeURIComponent(id)}`;
/** Minutes at 220 words a minute, at least one. */
const minutes = (words: number) => Math.max(1, Math.round(words / 220));

export default function DocumentationPage() {
  const docs = docsIndex.docs;
  const words = docs.reduce((a, d) => a + d.words, 0);
  const updated =
    docs
      .map((d) => d.updated)
      .sort()
      .at(-1) ?? "";
  const byId = new Map(docs.map((d) => [d.id, d]));
  const start = ["readme", "spec/protocol_spec", "docs/operations/direct-exit"]
    .map((id) => byId.get(id))
    .filter((d) => d !== undefined);
  const api = docs.find((d) => d.category === "API");
  const facts: [string, string][] = [
    ["Documents", n(docs.length)],
    ["Reading Time", `${n(Math.round(minutes(words) / 6) / 10)} h`],
    [
      "API Paths Described",
      `${docsIndex.api.described} / ${docsIndex.api.paths}`,
    ],
    ["Last Updated", updated ? dateFmt.format(new Date(updated)) : "—"],
  ];
  return (
    <HomeFrame>
      <PageHero
        tiles={HERO_TILES.documentation}
        eyebrow="Guides • APIs • Specifications"
        icon={BookOpen}
        title="Documentation"
        lead="The specification, operating guides and API reference the protocol is reviewed against, published from the repository with every build."
        art={art}
        actions={
          <>
            <Link to="/docs" className={accentButton}>
              <BookOpen aria-hidden className="size-[22px]" />
              Browse Documentation
              <ArrowRight aria-hidden className="size-[18px]" />
            </Link>
            {api ? (
              <Link to={docLink(api.id)} className={outlineButton}>
                Read API Reference
              </Link>
            ) : null}
          </>
        }
        aside={
          <Card
            aria-labelledby="glance-title"
            data-testid="docs-glance"
            className="flex flex-col rounded-[28px] px-[28px] pt-[30px] pb-[26px]"
          >
            <div className="flex items-start gap-[20px]">
              <span className="dash-accent flex size-[72px] shrink-0 items-center justify-center rounded-[20px]">
                <FileText aria-hidden className="size-[36px]" />
              </span>
              <div>
                <h2
                  id="glance-title"
                  className="text-[27px] leading-[34px] font-extrabold tracking-[-0.025em] text-[color:var(--tc-2a0d14)]"
                >
                  At a Glance
                </h2>
                <p className="mt-[4px] text-[17px] leading-[23px] text-[color:var(--tc-2a0d14)]">
                  {n(words)} words across {docs.length} documents.
                </p>
              </div>
            </div>
            <dl className="mt-[24px] grid flex-1 auto-rows-fr grid-cols-2 gap-[14px]">
              {facts.map(([label, value]) => (
                <div
                  key={label}
                  className="dash-glass relative rounded-[18px] px-[16px] py-[14px]"
                >
                  <dt className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                    {label}
                  </dt>
                  <dd className="figures mt-[2px] text-[24px] leading-[30px] font-bold whitespace-nowrap text-[color:var(--tc-2a0d14)]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <h3 className="mt-[22px] text-[17px] font-bold text-[color:var(--tc-2a0d14)]">
              Start Here
            </h3>
            <ul className="mt-[6px] flex flex-col">
              {start.map((d) => (
                <li key={d.id}>
                  <Link
                    to={docLink(d.id)}
                    className="flex items-center gap-[12px] rounded-[12px] px-[6px] py-[8px] text-[16px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white/70"
                  >
                    <FileText
                      aria-hidden
                      className="size-[20px] text-[color:var(--tc-c8102e)]"
                    />
                    {d.title}
                    <ArrowRight
                      aria-hidden
                      className="ml-auto size-[17px] text-[color:var(--tc-a3112e)]"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        }
      />
      <section aria-labelledby="library-title">
        <SectionHead
          id="library-title"
          badge={`${docs.length} Documents`}
          icon={FileText}
          title="The Library"
          body="Every published document by category, with when it last changed and how long it takes to read."
        />
        <div
          data-testid="docs-library"
          className="mt-[28px] grid gap-[17px] md:grid-cols-2 xl:grid-cols-3"
        >
          {CATEGORIES.map(({ id, body }) => {
            const Icon = CATEGORY_ICON[id] ?? FileText;
            const list = docs.filter((d) => d.category === id);
            return (
              <Card key={id} data-category={id} aria-labelledby={`cat-${id}`}>
                <div className="flex items-center gap-[14px]">
                  <span className="flex size-[50px] items-center justify-center rounded-[14px] bg-[color:var(--tc-fde6ec)]">
                    <Icon
                      aria-hidden
                      className="size-[26px] text-[color:var(--tc-c8102e)]"
                    />
                  </span>
                  <div className="min-w-0">
                    <CardTitle id={`cat-${id}`}>{id}</CardTitle>
                    <p className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                      {body}
                    </p>
                  </div>
                  <span className="figures ml-auto shrink-0 rounded-full bg-[color:var(--tc-fde6ec)] px-[11px] py-[2px] text-[14px] font-semibold text-[color:var(--tc-8a0f2a)]">
                    {list.length}
                  </span>
                </div>
                <ul className="mt-[12px] flex flex-col">
                  {list.map((d) => (
                    <li key={d.id}>
                      <Link
                        to={docLink(d.id)}
                        className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] px-[4px] py-[10px] hover:bg-white/60"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                            {d.title}
                          </span>
                          <span className="block text-[13.5px] text-[color:var(--tc-5a464e)]">
                            {dateFmt.format(new Date(d.updated))} ·{" "}
                            {minutes(d.words)} min read
                          </span>
                        </span>
                        <ArrowRight
                          aria-hidden
                          className="size-[17px] shrink-0 text-[color:var(--tc-a3112e)]"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
          <Card aria-labelledby="record-title" data-testid="docs-record">
            <div className="flex items-center gap-[14px]">
              <span className="flex size-[50px] items-center justify-center rounded-[14px] bg-[color:var(--tc-fde6ec)]">
                <GitCommitHorizontal
                  aria-hidden
                  className="size-[26px] text-[color:var(--tc-c8102e)]"
                />
              </span>
              <div className="min-w-0">
                <CardTitle id="record-title">Release Record</CardTitle>
                <p className="text-[14.5px] text-[color:var(--tc-5a464e)]">
                  {docsIndex.docs.length} documents · {docsIndex.api.paths} API
                  endpoints
                </p>
              </div>
            </div>
            <ul className="mt-[12px] flex flex-col">
              {docsIndex.commits.slice(0, 6).map((s) => (
                <li
                  key={s.commit}
                  className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] px-[4px] py-[10px]"
                >
                  <CircleCheck
                    aria-hidden
                    className="size-[20px] shrink-0 text-[#1f9d45]"
                  />
                  <span className="min-w-0 flex-1 truncate text-[15.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                    {s.subject}
                  </span>
                  <code className="figures ml-auto text-[13.5px] text-[color:var(--tc-5a464e)]">
                    {s.commit}
                  </code>
                </li>
              ))}
            </ul>
            <Link
              to={docLink("spec/release")}
              className="mt-[12px] flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)]"
            >
              Release Process
              <ArrowRight aria-hidden className="size-[16px]" />
            </Link>
          </Card>
        </div>
      </section>
      <section aria-labelledby="integrate-title">
        <SectionHead
          id="integrate-title"
          badge="For Integrators"
          icon={Code}
          title="Build on the Protocol"
          body="Read the chain through the documented API, encode redeemers from the published blueprint, and exit any agreement without this website."
        />
        <ul className="mt-[28px] grid gap-[17px] md:grid-cols-3">
          {[
            {
              title: "Read API",
              body: `${docsIndex.api.described} of ${docsIndex.api.paths} paths described in the OpenAPI reference.`,
              to: api ? docLink(api.id) : "/docs",
            },
            {
              title: "Smart Contracts",
              body: "The deployed scripts, their blueprint and a redeemer encoder.",
              to: "/app/contracts",
            },
            {
              title: "Direct Exit",
              body: "Repay or claim from the command line, with no dependency on this app.",
              to: docLink("docs/operations/direct-exit"),
            },
          ].map((x) => (
            <li key={x.title}>
              <Link
                to={x.to}
                className="dash-glass group relative flex h-full flex-col rounded-[22px] px-[24px] pt-[20px] pb-[20px] hover:bg-white/80"
              >
                <h3 className="text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]">
                  {x.title}
                </h3>
                <p className="mt-[6px] flex-1 text-[15.5px] leading-[22px] text-[color:var(--tc-3a2a31)]">
                  {x.body}
                </p>
                <span className="mt-[12px] flex items-center gap-[6px] text-[15px] font-semibold text-[color:var(--tc-a3112e)]">
                  Open {x.title}
                  <ArrowRight aria-hidden className="size-[16px]" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </HomeFrame>
  );
}
