import {
  Award,
  Check,
  Copy,
  Download,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Credit } from "../analytics/model";
import { Panel, TICKER } from "../dashboard/parts";
import type { AccountingRow } from "../report/accounting";
import { useAccountingRows } from "../report/use-accounting";
import {
  type Milestone,
  milestoneDate,
  milestoneShare,
  milestones,
} from "./milestones";
import { passportLink, shortAddress } from "./share-card";
import { roundRect } from "./share-passport";

const W = 1200;
const H = 630;

/** The milestone card (1200 x 630), in the passport card's style. */
export function drawMilestone(
  canvas: HTMLCanvasElement,
  m: Milestone,
  address: string,
  network: string,
) {
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext("2d");
  if (!x) return;
  const font = (size: number, weight = 500) =>
    `${weight} ${size}px Inter, "Segoe UI", Arial, sans-serif`;

  const bg = x.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#fff5f8");
  bg.addColorStop(1, "#f6d3dd");
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  x.fillStyle = "#5c0a1c";
  x.font = font(30, 800);
  x.fillText("CushionLend Shield", 64, 86);
  x.font = font(20, 600);
  x.fillStyle = "#9e0f2c";
  x.fillText(`MILESTONE · ${network.toUpperCase()}`, 64, 120);

  // Badge.
  const grad = x.createLinearGradient(64, 170, 344, 450);
  grad.addColorStop(0, "#5c0a1c");
  grad.addColorStop(1, "#b3123a");
  roundRect(x, 64, 166, 280, 290, 32);
  x.fillStyle = grad;
  x.fill();
  x.fillStyle = "#f3bccb";
  x.font = font(20, 700);
  x.textAlign = "center";
  x.fillText("REACHED", 204, 218);
  x.fillStyle = "#ffffff";
  x.font = font(m.badge.length > 2 ? 104 : 140, 850);
  x.fillText(m.badge, 204, 380);
  x.textAlign = "left";

  // Title, date and what it is.
  x.fillStyle = "#2a0710";
  x.font = font(56, 800);
  x.fillText(m.title, 392, 250);
  x.fillStyle = "#3b2a2e";
  x.font = font(28, 600);
  x.fillText(milestoneDate(m.atMs), 392, 304);
  roundRect(x, 392, 342, 744, 96, 18);
  x.fillStyle = "rgba(255,255,255,0.82)";
  x.fill();
  x.fillStyle = "#3b2a2e";
  x.font = font(22, 500);
  x.fillText(m.detail, 416, 398, 700);

  x.fillStyle = "#3b2a2e";
  x.font = font(20, 600);
  x.fillText(shortAddress(address), 64, 528);
  x.fillStyle = "#7a6468";
  x.font = font(17, 500);
  x.fillText(
    "Read from confirmed chain events. A record of past loans, not a credit rating.",
    64,
    564,
  );
}

/**
 * "You reached a milestone": the latest milestone in the connected
 * wallet's own record, as a branded image to download and a link to the
 * passport to share. Shown only when the record has one.
 */
export function MilestoneCard({
  c,
  address,
  network,
}: {
  c: Credit;
  address: string;
  network: string;
}) {
  // On load, milestones come from the history alone. The accounting rows
  // (which tell opened agreements from bought positions and carry the
  // reserve amounts) need every agreement's detail, so they are read only
  // when asked, once, sharing the CSV export's cache.
  const canRefine = c.protector.loans.length + c.lender.loans.length > 0;
  const [requested, setRequested] = useState(false);
  const [loaded, setLoaded] = useState<AccountingRow[] | null>(null);
  const { rows } = useAccountingRows(requested);
  useEffect(() => {
    if (!rows.data) return;
    setLoaded(rows.data);
    // One read per request: a later refresh of the history does not
    // read every agreement again.
    setRequested(false);
  }, [rows.data]);
  const refined = rows.data ?? loaded;
  const checking = requested && !rows.data && !rows.isError;
  const failed = !refined && rows.isError;
  const list = useMemo(() => milestones(c, refined, TICKER), [c, refined]);
  const m = list[0];
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const link = passportLink(window.location.origin, address);

  useEffect(() => {
    if (!m) return;
    let live = true;
    void (async () => {
      await document.fonts?.ready;
      if (!live || !canvas.current) return;
      drawMilestone(canvas.current, m, address, network);
      setImage(canvas.current.toDataURL("image/png"));
    })();
    return () => {
      live = false;
    };
  }, [m, address, network]);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  if (!m) return null;
  const share = milestoneShare(m, address);
  const date = milestoneDate(m.atMs);
  const download = () => {
    if (!image) return;
    const a = document.createElement("a");
    a.href = image;
    a.download = share.file;
    a.click();
  };
  const copy = () =>
    void navigator.clipboard?.writeText(link).then(() => setCopied(true));
  const native = async () => {
    try {
      await navigator.share({ title: m.title, text: share.text, url: link });
    } catch {
      // The user closed the share sheet.
    }
  };

  return (
    <Panel
      aria-labelledby="milestone-title"
      data-testid="milestone-card"
      data-milestone={m.id}
      className="px-[20px] pt-[16px] pb-[18px]"
    >
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <div className="min-w-0">
          <h2
            id="milestone-title"
            className="flex items-center gap-[10px] text-[20px] leading-[26px] font-bold text-[color:var(--tc-2a0d14)]"
          >
            <Award
              aria-hidden="true"
              strokeWidth={1.9}
              className="size-[24px] text-[color:var(--tc-c4142f)]"
            />
            You reached a milestone
          </h2>
          <p
            className="mt-[6px] text-[17px] text-[color:var(--tc-1e0a10)]"
            data-testid="milestone-headline"
          >
            <span className="font-bold">{m.title}</span>
            <span className="text-[color:var(--tc-3a2a31)]"> · {date}</span>
          </p>
          <p className="mt-[2px] text-[14.5px] text-[color:var(--tc-3a2a31)]">
            {m.detail} Share the card, or the link to your passport, where
            anyone can check the record.
          </p>
          <div className="mt-[12px] flex flex-wrap gap-[10px]">
            <Button onClick={download} disabled={!image}>
              <Download aria-hidden="true" className="size-[18px]" />
              Download milestone image
            </Button>
            <Button variant="secondary" onClick={copy}>
              {copied ? (
                <Check aria-hidden="true" className="size-[18px]" />
              ) : (
                <Copy aria-hidden="true" className="size-[18px]" />
              )}
              {copied ? "Passport link copied" : "Copy passport link"}
            </Button>
            {"share" in navigator ? (
              <Button variant="secondary" onClick={() => void native()}>
                <Share2 aria-hidden="true" className="size-[18px]" />
                Share milestone
              </Button>
            ) : null}
          </div>
          <p
            className="figures mt-[10px] rounded-[12px] bg-white/60 px-[12px] py-[6px] text-[13px] break-all"
            data-testid="milestone-link"
          >
            {link}
          </p>
          {list.length > 1 ? (
            <div className="mt-[12px]">
              <h3 className="text-[15px] font-semibold text-[color:var(--tc-2a0d14)]">
                Earlier milestones
              </h3>
              <ul
                className="mt-[4px] flex flex-col gap-[2px] text-[14px] text-[color:var(--tc-2a1218)]"
                data-testid="milestone-list"
              >
                {list.slice(1, 6).map((x) => (
                  <li key={x.id} data-milestone={x.id} data-loan={x.loanId}>
                    <span className="font-semibold">{x.title}</span> ·{" "}
                    {milestoneDate(x.atMs)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {canRefine ? (
            <div className="mt-[12px] flex flex-col gap-[6px]">
              {!refined ? (
                <>
                  <p className="text-[13.5px] text-[color:var(--tc-3a2a31)]">
                    These come from your history. Checking reads each of your
                    agreements once, to leave out positions you bought and to
                    add up the reserves you committed (1,000 and 10,000 {TICKER}{" "}
                    milestones).
                  </p>
                  <Button
                    variant="secondary"
                    className="self-start"
                    disabled={checking}
                    onClick={() => setRequested(true)}
                  >
                    <ShieldCheck aria-hidden="true" className="size-[18px]" />
                    {checking
                      ? "Checking reserve milestones…"
                      : "Check reserve milestones"}
                  </Button>
                </>
              ) : null}
              <p
                role="status"
                data-testid="milestone-refine-status"
                className="min-h-[20px] text-[13.5px] text-[color:var(--tc-3a2a31)]"
              >
                {refined
                  ? "Checked against each agreement's reserve amounts."
                  : failed
                    ? "The agreements could not be read. Try again."
                    : ""}
              </p>
            </div>
          ) : null}
        </div>
        <div className="min-w-0">
          <canvas ref={canvas} className="hidden" />
          {image ? (
            <img
              src={image}
              alt={`Milestone card: ${m.title}, ${date}`}
              className="w-full rounded-[16px] border border-[#f0d3db]"
              data-testid="milestone-image"
            />
          ) : (
            <div className="aspect-[1200/630] w-full animate-pulse rounded-[16px] bg-[#fdf1f4]" />
          )}
        </div>
      </div>
    </Panel>
  );
}
