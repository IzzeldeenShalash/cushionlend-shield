import {
  Box,
  Check,
  Copy,
  HandCoins,
  House,
  Layers,
  Repeat,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import art from "../assets/dashboard/notfound-art.webp";
import { accentAction } from "../components/screen";

const SHORTCUTS = [
  { label: "Lend", to: "/app/market/new", icon: Layers },
  { label: "Borrow", to: "/app/market", icon: HandCoins },
  { label: "3D Explorer", to: "/app/explorer", icon: Box },
  { label: "Secondary Market", to: "/app/positions", icon: Repeat },
];

export default function NotFound() {
  const errorId = useMemo(
    () =>
      Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    [],
  );
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(errorId).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="grid min-h-full place-items-center py-[20px]">
      <section
        aria-labelledby="not-found-title"
        className="dash-glass relative flex w-full max-w-[860px] flex-col items-center rounded-[30px] px-[32px] pt-[26px] pb-[32px] text-center max-sm:px-[16px]"
      >
        <img
          src={art}
          alt=""
          aria-hidden="true"
          className="pointer-events-none h-auto w-[min(540px,92%)] select-none"
        />
        <p
          aria-hidden="true"
          className="-mt-[6px] bg-[linear-gradient(180deg,var(--tc-c4142f),var(--tc-7c0a23)_70%,var(--tc-5c0a1c))] bg-clip-text text-[104px] leading-[104px] font-extrabold tracking-[-0.03em] text-transparent drop-shadow-[0_6px_10px_rgb(124_10_35/0.22)] max-sm:text-[76px] max-sm:leading-[80px]"
        >
          404
        </p>
        <h1
          id="not-found-title"
          className="mt-[2px] text-[38px] leading-[44px] font-bold tracking-[-0.01em] text-[color:var(--tc-2a0d14)] max-sm:text-[28px] max-sm:leading-[34px]"
        >
          Page not found
        </h1>
        <p className="mt-[10px] flex flex-wrap items-center justify-center gap-x-[10px] gap-y-2 text-[17px] text-[color:var(--tc-3a2a31)]">
          This address does not match any screen. Reference
          <span className="dash-tile relative inline-flex items-center gap-[8px] rounded-full px-[14px] py-[4px]">
            <code className="font-mono text-[16px] font-semibold text-[color:var(--tc-a3112e)]">
              {errorId}
            </code>
            <button
              type="button"
              onClick={copy}
              aria-label={copied ? "Reference copied" : "Copy reference"}
              className="grid size-[24px] place-items-center rounded-[7px] text-[color:var(--tc-a3112e)] hover:bg-white/70"
            >
              {copied ? (
                <Check aria-hidden className="size-[16px]" />
              ) : (
                <Copy aria-hidden className="size-[16px]" />
              )}
            </button>
          </span>
        </p>
        <div className="mt-[24px] flex flex-wrap justify-center gap-[24px] max-sm:gap-[12px]">
          <Link
            to="/app"
            className={`${accentAction} h-[52px] min-w-[240px] text-[17px]`}
          >
            <House aria-hidden className="size-[19px]" />
            Go to overview
          </Link>
          <Link
            to="/"
            className="inline-flex h-[52px] min-w-[180px] items-center justify-center rounded-[16px] border-[1.5px] border-[color:var(--tc-c4142f)] bg-white/70 px-[22px] text-[17px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-white"
          >
            Start page
          </Link>
        </div>
        <nav
          aria-label="Popular screens"
          className="mt-[28px] w-full max-w-[760px]"
        >
          <ul className="grid grid-cols-2 gap-[18px] sm:grid-cols-4 max-sm:gap-[10px]">
            {SHORTCUTS.map(({ label, to, icon: Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="dash-tile relative flex h-full min-h-[118px] flex-col items-center justify-center gap-[10px] rounded-[20px] px-[10px] py-[14px] text-[17px] leading-[22px] font-semibold text-[color:var(--tc-2a0d14)] transition hover:-translate-y-[2px] hover:text-[color:var(--tc-c4142f)]"
                >
                  <Icon
                    aria-hidden
                    strokeWidth={1.8}
                    className="size-[34px] text-[color:var(--tc-c4142f)]"
                  />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </div>
  );
}
