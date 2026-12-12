import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useChainScope } from "../../lib/chain";
import { cn } from "../../lib/cn";
import { duration, NATIVE_LANE, type OfferView, rate, units } from "./model";
import {
  closedOffers,
  historyKey,
  parseHistory,
  type RepeatableOffer,
  rememberOffers,
  repeatDraft,
  repeatPath,
} from "./repeat-offer";

/*
 * "Repeat this offer": the lender's own expired, accepted or cancelled
 * offers open the create-offer form prefilled with the same terms. The
 * index lists only open offers, so this browser remembers the wallet's
 * own offers it has seen open, to offer the closed ones for repeating.
 */

function read(key: string): RepeatableOffer[] {
  try {
    return parseHistory(JSON.parse(window.localStorage.getItem(key) ?? "[]"));
  } catch {
    return [];
  }
}

function write(key: string, list: RepeatableOffer[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Storage is optional; closed offers then cannot be repeated later.
  }
}

/**
 * The wallet's remembered offers that are no longer open. `open` is the
 * index's list of the wallet's open offers (undefined while loading).
 */
export function useClosedOffers(
  address: string | null,
  open: OfferView[] | undefined,
): RepeatableOffer[] {
  const scope = useChainScope();
  const key = scope && address ? historyKey(scope.network, address) : null;
  const [history, setHistory] = useState<{
    key: string | null;
    list: RepeatableOffer[];
  }>({ key: null, list: [] });
  useEffect(() => {
    if (!key || !open) return;
    const prev = read(key);
    const next = rememberOffers(prev, open);
    if (JSON.stringify(next) !== JSON.stringify(prev)) write(key, next);
    setHistory((h) =>
      h.key === key && JSON.stringify(h.list) === JSON.stringify(next)
        ? h
        : { key, list: next },
    );
  }, [key, open]);
  return key && open && history.key === key
    ? closedOffers(history.list, open)
    : [];
}

const LINK =
  "dash-tile relative inline-flex h-[36px] items-center justify-center gap-[7px] rounded-[10px] px-[14px] text-[13.5px] font-semibold whitespace-nowrap text-[color:var(--tc-a3112e)]";

/** Opens the create-offer form with this offer's terms. */
export function RepeatOfferLink({
  offer,
  className,
}: {
  offer: RepeatableOffer;
  className?: string;
}) {
  const draft = repeatDraft(offer, NATIVE_LANE.principalUnit);
  if (!draft) return null;
  return (
    <Link
      to={repeatPath(draft)}
      data-repeat-offer={offer.ref}
      className={cn(LINK, className)}
    >
      <RotateCcw aria-hidden="true" strokeWidth={2} className="size-[15px]" />
      Repeat this offer
      <span className="sr-only">
        {" "}
        of {units(offer.principal)} at {rate(offer.interest, offer.principal)}
      </span>
    </Link>
  );
}

/** The wallet's closed offers, each with "Repeat this offer". */
export function ClosedOffers({ offers }: { offers: RepeatableOffer[] }) {
  const repeatable = offers.filter(
    (o) => repeatDraft(o, NATIVE_LANE.principalUnit) !== null,
  );
  if (repeatable.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="closed-offers">
      <h3 className="text-base font-semibold">Closed offers</h3>
      <p className="text-sm text-ink-muted">
        Offers of this wallet that were accepted or cancelled, as this browser
        saw them. Repeat one to post the same terms again.
      </p>
      <ul className="flex flex-col gap-2">
        {repeatable.map((o) => (
          <li
            key={o.ref}
            data-closed-offer={o.ref}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] bg-white/40 px-4 py-3"
          >
            <span className="figures text-sm">
              {units(o.principal)} · {rate(o.interest, o.principal)} ·{" "}
              {duration(o.durationMs)} · no longer open
            </span>
            <RepeatOfferLink offer={o} />
          </li>
        ))}
      </ul>
    </div>
  );
}
