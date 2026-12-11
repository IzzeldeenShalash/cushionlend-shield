import { useId } from "react";
import { cn } from "../lib/cn";

/**
 * The stacked-layers CushionLend mark (design/dashboard-reference.png),
 * drawn as a vector so it has no background and stays sharp at any size.
 */
export function BrandMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const g = (name: string) => `url(#${id}-${name})`;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      className={cn("shrink-0 select-none", className)}
    >
      <defs>
        <linearGradient id={`${id}-top`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="var(--tc-fde4ec)" />
          <stop offset="0.55" stopColor="var(--tc-f3a9bd)" />
          <stop offset="1" stopColor="var(--tc-e47390)" />
        </linearGradient>
        <linearGradient id={`${id}-left`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--tc-d8385d)" />
          <stop offset="1" stopColor="var(--tc-a3112e)" />
        </linearGradient>
        <linearGradient id={`${id}-right`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--tc-a8143a)" />
          <stop offset="1" stopColor="var(--tc-760920)" />
        </linearGradient>
        <linearGradient id={`${id}-mid`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--tc-f6c2d0)" />
          <stop offset="1" stopColor="var(--tc-e88aa3)" />
        </linearGradient>
        <linearGradient id={`${id}-base`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="var(--tc-ec7894)" />
          <stop offset="1" stopColor="var(--tc-c42750)" />
        </linearGradient>
      </defs>
      {/* base slab */}
      <path d="M8 64 50 85 92 64 92 74 50 95 8 74Z" fill={g("left")} />
      <path d="M50 85 92 64 92 74 50 95Z" fill={g("right")} />
      <path d="M50 43 92 64 50 85 8 64Z" fill={g("base")} />
      {/* middle sheet */}
      <path d="M12 52 50 71 88 52 88 57 50 76 12 57Z" fill={g("mid")} />
      <path d="M50 33 88 52 50 71 12 52Z" fill="var(--tc-fbd9e3)" />
      {/* top block */}
      <path d="M12 26 50 45 50 63 12 44Z" fill={g("left")} />
      <path d="M50 45 88 26 88 44 50 63Z" fill={g("right")} />
      <path d="M50 7 88 26 50 45 12 26Z" fill={g("top")} />
      <path
        d="M50 7 88 26 50 45 12 26Z M12 26 12 44 50 63 88 44 88 26 M50 45 50 63"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.75"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path
        d="M8 64 50 85 92 64 M50 85 50 95"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}
