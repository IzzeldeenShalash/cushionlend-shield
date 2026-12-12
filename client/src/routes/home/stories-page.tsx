import {
  ArrowUpRight,
  BookOpenText,
  Briefcase,
  Building2,
  CircleCheck,
  HandCoins,
  type LucideIcon,
  Paintbrush,
  ShieldCheck,
  Store,
  Terminal,
  UserRound,
} from "lucide-react";
import { Link } from "react-router";
import {
  checkPath,
  STORIES,
  type StepKind,
  type Story,
  shortHash,
  TX_SOURCE,
} from "../../features/business/stories";
import { cn } from "../../lib/cn";
import { AMBER, Card, Eyebrow, GREY, HomeFrame, outlineButton } from "./shared";

/**
 * Use-case stories (public): three illustrative people walked through the
 * protocol step by step, each step linked to a real, confirmed Preprod test
 * transaction of the same kind, opened in the /check page.
 */

const PERSONA_ICON: Record<Story["id"], LucideIcon> = {
  freelancer: Paintbrush,
  shop: Store,
  dao: Building2,
};

const STEP_LABEL: Record<StepKind, string> = {
  offer: "Offer",
  protect: "Protect",
  borrow: "Borrow",
  partial: "Partial repayment",
  repay: "Repay",
  refinance: "Refinance",
  default: "Default claim",
  sell: "Position sale",
};

const STEP_ICON: Record<StepKind, LucideIcon> = {
  offer: HandCoins,
  protect: ShieldCheck,
  borrow: HandCoins,
  partial: CircleCheck,
  repay: CircleCheck,
  refinance: CircleCheck,
  default: ShieldCheck,
  sell: Store,
};

function StoryCard({ story }: { story: Story }) {
  const Icon = PERSONA_ICON[story.id];
  const titleId = `story-${story.id}`;
  return (
    <Card
      aria-labelledby={titleId}
      data-story={story.id}
      className="px-[28px] pt-[24px] pb-[26px] max-sm:px-[16px]"
    >
      <div className="flex flex-wrap items-start gap-x-[16px] gap-y-3">
        <span className="flex size-[56px] shrink-0 items-center justify-center rounded-[16px] bg-[color:var(--tc-fde6ec)]">
          <Icon
            aria-hidden
            className="size-[28px] text-[color:var(--tc-c8102e)]"
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-[8px] text-[15px] font-semibold text-[color:var(--tc-5c0b1e)]">
            <UserRound aria-hidden className="size-[17px]" />
            {story.persona}
            <span
              data-illustrative
              className={cn(
                "inline-flex h-[26px] items-center rounded-full px-[10px] text-[12.5px] font-bold",
                AMBER,
              )}
            >
              Illustrative person
            </span>
          </p>
          <h2
            id={titleId}
            className="mt-[4px] text-[30px] leading-[36px] font-extrabold tracking-[-0.03em] text-[color:var(--tc-2a0a12)] max-sm:text-[24px] max-sm:leading-[30px]"
          >
            {story.title}
          </h2>
          <p className="mt-[6px] max-w-[880px] text-[16.5px] leading-[24px] text-[color:var(--tc-2a0d14)]">
            {story.need}
          </p>
        </div>
      </div>

      <dl className="mt-[16px] flex flex-wrap gap-[8px]">
        {story.terms.map((t) => (
          <div
            key={t.label}
            className="dash-tile rounded-[12px] px-[12px] py-[6px] text-[14px]"
          >
            <dt className="text-[12.5px] text-[color:var(--tc-5a464e)]">
              {t.label}
            </dt>
            <dd className="figures font-semibold text-[color:var(--tc-2a0d14)]">
              {t.value}
            </dd>
          </div>
        ))}
      </dl>

      <ol className="mt-[18px] grid gap-[12px] lg:grid-cols-2 2xl:grid-cols-4">
        {story.steps.map((s, i) => {
          const StepIcon = STEP_ICON[s.kind];
          return (
            <li
              key={s.tx.hash}
              data-step={s.kind}
              className="flex flex-col rounded-[18px] border border-white/80 bg-white/45 px-[16px] pt-[14px] pb-[14px]"
            >
              <p className="flex items-center gap-[8px] text-[13px] font-bold tracking-[0.02em] text-[color:var(--tc-8a0f2a)] uppercase">
                <span className="figures grid size-[26px] place-items-center rounded-full bg-[color:var(--tc-f5d6df)] text-[13px]">
                  {i + 1}
                </span>
                <StepIcon aria-hidden className="size-[16px]" />
                {STEP_LABEL[s.kind]}
              </p>
              <h3 className="mt-[8px] text-[17px] leading-[23px] font-bold text-[color:var(--tc-2a0d14)]">
                {s.title}
              </h3>
              <p className="mt-[4px] flex-1 text-[14.5px] leading-[21px] text-[color:var(--tc-2a0d14)]">
                {s.body}
              </p>
              <p className="mt-[8px] text-[13px] text-[color:var(--tc-5a464e)]">
                Signed by: {s.signer}
              </p>
              <Link
                to={checkPath(s.tx.hash)}
                data-tx={s.tx.hash}
                className="mt-[10px] flex min-h-[44px] items-center gap-[8px] rounded-[12px] bg-white/80 px-[12px] py-[6px] text-[14px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white"
              >
                <span className="min-w-0 flex-1">
                  Real Preprod test transaction
                  <span className="figures block text-[12.5px] font-medium text-[color:var(--tc-3a2a31)]">
                    {shortHash(s.tx.hash)}
                  </span>
                </span>
                {s.tx.cliExit ? (
                  <span
                    title="Built with the standalone command-line exit"
                    className={cn(
                      "inline-flex h-[24px] items-center gap-[4px] rounded-full px-[8px] text-[12px] font-bold",
                      GREY,
                    )}
                  >
                    <Terminal aria-hidden className="size-[13px]" />
                    CLI
                  </span>
                ) : null}
                <ArrowUpRight aria-hidden className="size-[17px] shrink-0" />
                <span className="sr-only">
                  , check transaction {s.tx.hash} ({s.tx.record})
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <p className="mt-[16px] rounded-[14px] bg-white/60 px-[14px] py-[10px] text-[15px] leading-[22px] text-[color:var(--tc-2a0d14)]">
        <strong>Outcome. </strong>
        {story.outcome}
      </p>
    </Card>
  );
}

export default function StoriesPage() {
  return (
    <HomeFrame>
      <section aria-labelledby="page-title" className="mt-[34px]">
        <div className="min-w-0 xl:pl-[40px]">
          <Eyebrow icon={BookOpenText}>
            Public • Use cases • Cardano Preprod
          </Eyebrow>
          <h1
            id="page-title"
            className="mt-[20px] text-[58px] leading-[62px] font-extrabold tracking-[-0.045em] text-[color:var(--tc-2a0a12)] max-sm:text-[40px] max-sm:leading-[44px]"
          >
            Use-case stories
          </h1>
          <p className="mt-[16px] max-w-[860px] text-[20px] leading-[28px] tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[17px] max-sm:leading-[24px]">
            A freelancer, a shop and a DAO, walked through borrowing,
            protection, repayment and default with the protocol's real rules.
            Every step links a real transaction of that kind on the Preprod
            testnet.
          </p>
          <p
            data-testid="stories-note"
            className="mt-[18px] max-w-[980px] rounded-[14px] border border-[#f1d29b] bg-[#fdf3e3] px-[16px] py-[12px] text-[15px] leading-[22px] text-[#8a4a06]"
          >
            The people, their amounts and their reasons are illustrative. The
            linked transactions are real, confirmed test transactions from the
            protocol's Preprod lifecycle run (recorded in{" "}
            <code className="figures">{TX_SOURCE}</code>); they show the same
            kind of step, not these people's loans. Preprod assets have no
            monetary value.
          </p>
          <div className="mt-[20px] flex flex-wrap gap-[14px]">
            <Link to="/business" className={outlineButton}>
              <Briefcase
                aria-hidden
                className="size-[18px] text-[color:var(--tc-c8102e)]"
              />
              Business model
            </Link>
            <Link to="/check" className={outlineButton}>
              Check any transaction
            </Link>
          </div>
        </div>
      </section>
      <div className="flex flex-col gap-[28px]">
        {STORIES.map((s) => (
          <StoryCard key={s.id} story={s} />
        ))}
      </div>
    </HomeFrame>
  );
}
