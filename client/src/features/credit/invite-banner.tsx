import { UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { useCredit } from "../analytics/model";
import { grade } from "./grade";
import { readInvite, rememberInvite } from "./invite";

/**
 * The home page's welcome for a visitor who followed an invite link. It
 * names the inviter's grade only when the link carries their address, the
 * code matches it and the public record reads A or A+; otherwise it is a
 * neutral welcome. Nothing is earned by inviting.
 */
export function InviteBanner() {
  const { search } = useLocation();
  const invite = useMemo(() => readInvite(search), [search]);
  const [closed, setClosed] = useState(false);
  const credit = useCredit(invite?.from ?? undefined);

  useEffect(() => {
    if (!invite) return;
    try {
      rememberInvite(window.localStorage, invite.code, Date.now());
    } catch {
      // Storage blocked: the invite is only a courtesy.
    }
  }, [invite]);

  if (!invite || closed) return null;
  const b = credit.data?.borrower;
  const g = b ? grade(b.repaid, b.defaulted) : null;
  const verified = invite.from && (g === "A+" || g === "A") ? g : null;

  return (
    <section
      aria-label="Invitation"
      data-testid="invite-banner"
      data-verified={verified ?? "none"}
      className="dash-glass relative mt-[22px] flex items-center gap-[16px] rounded-[22px] px-[22px] py-[16px] max-sm:items-start max-sm:px-[16px]"
    >
      <span className="flex size-[46px] shrink-0 items-center justify-center rounded-[14px] bg-[color:var(--tc-fde6ec)]">
        <UserPlus
          aria-hidden
          className="size-[24px] text-[color:var(--tc-c8102e)]"
        />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[18px] leading-[24px] font-bold text-[color:var(--tc-2a0d14)]">
          {verified
            ? `Invited by a CushionLend member with a grade ${verified} record`
            : "You were invited to CushionLend Shield"}
        </p>
        <p className="mt-[2px] text-[15px] leading-[21px] text-[color:var(--tc-3a2a31)]">
          {verified && invite.from ? (
            <>
              Read from their confirmed loans on Preprod.{" "}
              <Link
                to={`/app/credit/${encodeURIComponent(invite.from)}`}
                className="font-semibold text-[color:var(--tc-a3112e)] underline"
              >
                See their passport
              </Link>
              .{" "}
            </>
          ) : null}
          Lend, borrow or protect loans on Cardano's Preprod testnet; try the
          calculator below or the demo account, no wallet needed.
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss the invitation"
        onClick={() => setClosed(true)}
        className="flex size-[36px] shrink-0 items-center justify-center rounded-full text-[color:var(--tc-5a464e)] hover:bg-white/70"
      >
        <X aria-hidden className="size-[18px]" />
      </button>
    </section>
  );
}
