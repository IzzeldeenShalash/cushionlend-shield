import { Check, Copy, Share2, UserPlus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { isDemo } from "../demo/demo-mode";
import { QrCodeBlock } from "../share/qr-code";
import { badgeDataUrl, badgeOf, badgeSnippets, badgeUrl } from "./badge";
import { INVITE_MESSAGE, inviteCode, inviteLink } from "./invite";

/** Copied state that resets after two seconds. */
function useCopied() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (text: string) =>
    void navigator.clipboard?.writeText(text).then(() => setCopied(true));
  return [copied, copy] as const;
}

/** A labelled, read-only snippet with its own Copy button. */
function CopyBlock({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId: string;
}) {
  const id = useId();
  const [copied, copy] = useCopied();
  return (
    <div className="mt-[10px]">
      <div className="flex items-center justify-between gap-[10px]">
        <label htmlFor={id} className="text-[14px] font-semibold">
          {label}
        </label>
        <Button
          variant="ghost"
          onClick={() => copy(value)}
          className="h-[32px] min-h-0 px-[10px] text-[14px]"
        >
          {copied ? (
            <Check aria-hidden="true" className="size-[16px]" />
          ) : (
            <Copy aria-hidden="true" className="size-[16px]" />
          )}
          {copied ? `${label} copied` : `Copy ${label}`}
        </Button>
      </div>
      <textarea
        id={id}
        readOnly
        rows={2}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="figures mt-[4px] w-full resize-none rounded-[12px] border border-[#f0d3db] bg-[#fdf3f6] px-[12px] py-[8px] text-[13px] break-all text-[color:var(--tc-2a0d14)]"
        data-testid={testId}
      />
    </div>
  );
}

/**
 * Embed badge: the server's SVG badge of this record, with HTML and
 * Markdown that link it to the passport page. Demo mode (and an unreachable
 * server) previews the same badge drawn in the browser.
 */
export function EmbedBadge({
  record,
  address,
}: {
  record: { repaid: number; defaulted: number };
  address: string;
}) {
  const origin = window.location.origin;
  const live = badgeUrl(origin, address);
  const local = badgeDataUrl(badgeOf(record));
  const [src, setSrc] = useState(() => (isDemo() ? local : live));
  const snippets = badgeSnippets(origin, address);
  const b = badgeOf(record);
  return (
    <section
      aria-labelledby="embed-badge-title"
      className="mt-[20px] border-t border-[#f0d3db] pt-[16px]"
      data-testid="embed-badge"
    >
      <h3 id="embed-badge-title" className="text-[17px] font-bold">
        Embed badge
      </h3>
      <p className="mt-[2px] text-[14px] text-[color:var(--tc-3a2a31)]">
        Show your record on another site or a README. The badge is read from the
        chain each time it loads and links to this passport.
      </p>
      <div className="mt-[10px] flex min-h-[28px] items-center rounded-[12px] bg-[#fdf3f6] px-[12px] py-[8px]">
        <img
          src={src}
          onError={() => setSrc(local)}
          alt={`${b.label}: ${b.message}`}
          height={20}
          loading="lazy"
          className="h-[20px] w-auto"
          data-testid="badge-preview"
        />
      </div>
      <CopyBlock label="HTML" value={snippets.html} testId="badge-html" />
      <CopyBlock
        label="Markdown"
        value={snippets.markdown}
        testId="badge-markdown"
      />
    </section>
  );
}

/**
 * Invite a friend: a link to the home page with this address's invite code.
 * Optionally the link carries the address, so the friend's page can read
 * the record and name its grade. There are no rewards for inviting.
 */
export function InviteFriend({ address }: { address: string }) {
  const [withRecord, setWithRecord] = useState(true);
  const [copied, copy] = useCopied();
  const link = inviteLink(window.location.origin, address, withRecord);
  const text = `${INVITE_MESSAGE} ${link}`;
  const share = async () => {
    try {
      await navigator.share({
        title: "CushionLend Shield",
        text: INVITE_MESSAGE,
        url: link,
      });
    } catch {
      // The user closed the share sheet.
    }
  };
  return (
    <section
      aria-labelledby="invite-title"
      className="mt-[20px] border-t border-[#f0d3db] pt-[16px]"
      data-testid="invite-friend"
      data-code={inviteCode(address)}
    >
      <h3
        id="invite-title"
        className="flex items-center gap-[8px] text-[17px] font-bold"
      >
        <UserPlus aria-hidden="true" className="size-[18px]" />
        Invite a friend
      </h3>
      <p className="mt-[2px] text-[14px] text-[color:var(--tc-3a2a31)]">
        Send a friend to CushionLend Shield with a short note. Inviting earns
        nothing; it is just a link.
      </p>
      <label className="mt-[10px] flex items-start gap-[10px] text-[14px]">
        <input
          type="checkbox"
          checked={withRecord}
          onChange={(e) => setWithRecord(e.target.checked)}
          className="mt-[3px] size-[16px] accent-[#9e0f2c]"
          data-testid="invite-with-record"
        />
        <span>
          Let them see my grade (adds my address to the link, like the passport
          link does)
        </span>
      </label>
      <p
        className="mt-[10px] rounded-[12px] bg-[#fdf3f6] px-[12px] py-[8px] text-[14px]"
        data-testid="invite-message"
      >
        {INVITE_MESSAGE}{" "}
        <span className="figures break-all" data-testid="invite-link">
          {link}
        </span>
      </p>
      <QrCodeBlock
        value={link}
        what="invite link"
        file={`cushionlend-invite-${inviteCode(address)}`}
        className="mt-[10px]"
        testId="invite-qr"
      />
      <div className="mt-[10px] flex flex-wrap gap-[10px]">
        <Button variant="secondary" onClick={() => copy(text)}>
          {copied ? (
            <Check aria-hidden="true" className="size-[18px]" />
          ) : (
            <Copy aria-hidden="true" className="size-[18px]" />
          )}
          {copied ? "Invite copied" : "Copy invite"}
        </Button>
        {"share" in navigator ? (
          <Button variant="secondary" onClick={() => void share()}>
            <Share2 aria-hidden="true" className="size-[18px]" />
            Share invite
          </Button>
        ) : null}
      </div>
    </section>
  );
}
