import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "../lib/cn";

/**
 * The designs' screen language for the screens that have no reference of
 * their own (agreement, repay, refinance, borrow, listing, analytics,
 * explorer detail, settings): the title with its red icon badge, figure
 * tiles, glass panels with icon headings and the red action buttons.
 */

export function ScreenHeader({
  title,
  icon: Icon,
  badge,
  subtitle,
  children,
}: {
  title: ReactNode;
  icon: LucideIcon;
  badge?: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="pt-[14px]">
      <h1 className="flex flex-wrap items-center gap-x-[14px] gap-y-2 text-[32px] leading-[40px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[26px] max-sm:leading-[34px]">
        <span className="min-w-0 break-words">{title}</span>
        <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] border-[2.5px] border-[color:var(--tc-c4142f)]">
          <Icon
            aria-hidden="true"
            strokeWidth={2.2}
            className="size-[20px] text-[color:var(--tc-c4142f)]"
          />
        </span>
        {badge}
      </h1>
      {subtitle ? (
        <p className="mt-[2px] text-[16px] text-[color:var(--tc-3a2a31)]">
          {subtitle}
        </p>
      ) : null}
      {children}
    </header>
  );
}

/** A header row with the screen's art beside it on wide screens. */
export function ScreenTop({
  art,
  children,
}: {
  art?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-[16px] 2xl:grid-cols-[1040fr_316fr]">
      <div className="min-w-0">{children}</div>
      {art ? (
        <div className="relative hidden 2xl:block" aria-hidden="true">
          <img
            src={art}
            alt=""
            className="pointer-events-none absolute -top-[10px] right-0 h-[250px] w-[300px] object-contain select-none"
          />
        </div>
      ) : null}
    </div>
  );
}

const TONE = {
  green: "bg-[#d5f2db] text-[#17702f]",
  amber: "bg-[#fdebc9] text-[#8a5200]",
  red: "bg-[color:var(--tc-fde8ec)] text-[color:var(--tc-c4142f)]",
  grey: "bg-[color:var(--tc-efe6ea)] text-[color:var(--tc-5a464e)]",
  rose: "bg-[color:var(--tc-fbd9e3)] text-[color:var(--tc-a3112e)]",
} as const;
export type Tone = keyof typeof TONE;

export function StatusPill({
  tone,
  className,
  children,
  ...rest
}: {
  tone: Tone;
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex h-[26px] items-center justify-center rounded-full px-[12px] text-[14px] leading-none font-semibold whitespace-nowrap capitalize",
        TONE[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}

/** One figure in the row under a screen's title. */
export function Figure({
  icon: Icon,
  label,
  value,
  sub,
  tip,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  /** An "Explain this" button beside the label (components/term.tsx). */
  tip?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "dash-glass relative flex min-w-0 flex-col rounded-[18px] px-[18px] pt-[14px] pb-[14px] max-sm:px-[12px] max-sm:pt-[11px] max-sm:pb-[11px]",
        className,
      )}
    >
      <p className="flex items-center gap-[9px] text-[15px] leading-[20px] font-medium text-[color:var(--tc-2a0d14)] max-sm:gap-[6px] max-sm:text-[13px]">
        <Icon
          aria-hidden="true"
          strokeWidth={2}
          className="size-[20px] shrink-0 text-[color:var(--tc-c4142f)] max-sm:size-[16px]"
        />
        <span className="truncate">{label}</span>
        {tip}
      </p>
      <p className="figures mt-[10px] truncate text-[26px] leading-[32px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:mt-[6px] max-sm:text-[19px] max-sm:leading-[24px]">
        {value}
      </p>
      {sub ? (
        <div className="mt-[4px] text-[13.5px] leading-[18px] text-[color:var(--tc-5a464e)] max-sm:text-[12px] max-sm:leading-[16px]">
          {sub}
        </div>
      ) : null}
    </div>
  );
}

/** A glass panel. */
export function GlassPanel({
  className,
  children,
  ...rest
}: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        "dash-glass relative min-w-0 rounded-[18px] px-[20px] pt-[16px] pb-[18px]",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

/** A panel's heading: red icon, dark-red title, optional line under it. */
export function PanelHead({
  id,
  icon: Icon,
  sub,
  aside,
  children,
}: {
  id?: string;
  icon?: LucideIcon;
  sub?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 max-sm:flex-wrap">
      <div className="min-w-0 flex-1 max-sm:min-w-[min(100%,240px)]">
        <h2
          id={id}
          className="flex min-w-0 items-center gap-[9px] text-[19px] leading-[26px] font-bold tracking-[-0.01em] text-[color:var(--tc-5c0a1c)]"
        >
          {Icon ? (
            <Icon
              aria-hidden="true"
              strokeWidth={2}
              className="size-[22px] shrink-0 text-[color:var(--tc-c4142f)]"
            />
          ) : null}
          {children}
        </h2>
        {sub ? (
          <p className="mt-[2px] text-[14px] leading-[19px] text-[color:var(--tc-3a2a31)]">
            {sub}
          </p>
        ) : null}
      </div>
      {aside}
    </div>
  );
}

/** Label and value rows inside a panel. */
export function Facts({
  rows,
  className,
}: {
  rows: { label: string; value: ReactNode; testId?: string }[];
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "figures grid grid-cols-1 gap-x-[28px] 2xl:grid-cols-2",
        className,
      )}
    >
      {rows.map((r) => (
        <div
          key={r.label}
          className="flex items-center justify-between gap-4 border-b border-[color:var(--tc-f0e2e8)] py-[9px]"
        >
          <dt className="text-[15px] text-[color:var(--tc-5a464e)]">
            {r.label}
          </dt>
          <dd
            data-testid={r.testId}
            className="text-right text-[15px] font-semibold text-[color:var(--tc-2a0d14)]"
          >
            {r.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const accentAction =
  "dash-accent relative inline-flex h-[44px] items-center justify-center gap-[10px] rounded-[14px] px-[20px] text-[15.5px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50";
export const quietAction =
  "dash-glass relative inline-flex h-[44px] items-center justify-center gap-[10px] rounded-[14px] px-[18px] text-[15.5px] font-semibold whitespace-nowrap text-[color:var(--tc-2a0d14)] hover:bg-white/80";

/** A link styled as the screens' secondary action. */
export function QuietLink({
  to,
  children,
  className,
}: {
  to: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link to={to} className={cn(quietAction, className)}>
      {children}
    </Link>
  );
}

/** Whole ADA with up to two decimals, for a figure tile. */
export const adaShort = (lovelace: string | bigint) =>
  `${(Number(BigInt(lovelace)) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
