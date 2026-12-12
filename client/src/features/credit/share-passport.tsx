import { Check, Copy, Download, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import type { Credit } from "../analytics/model";
import { QrCodeBlock } from "../share/qr-code";
import {
  type PassportShare,
  passportLink,
  passportShare,
  shortAddress,
} from "./share-card";
import { EmbedBadge, InviteFriend } from "./share-extras";

const W = 1200;
const H = 630;

export function roundRect(
  x: CanvasRenderingContext2D,
  left: number,
  top: number,
  w: number,
  h: number,
  r: number,
) {
  x.beginPath();
  x.moveTo(left + r, top);
  x.arcTo(left + w, top, left + w, top + h, r);
  x.arcTo(left + w, top + h, left, top + h, r);
  x.arcTo(left, top + h, left, top, r);
  x.arcTo(left, top, left + w, top, r);
  x.closePath();
}

/** Draws the card (1200 x 630, the size social sites preview) on a canvas. */
export function drawPassport(
  canvas: HTMLCanvasElement,
  s: PassportShare,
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

  // Header: brand and network.
  x.fillStyle = "#5c0a1c";
  x.font = font(30, 800);
  x.fillText("CushionLend Shield", 64, 86);
  x.font = font(20, 600);
  x.fillStyle = "#9e0f2c";
  const tag = `CREDIT PASSPORT · ${network.toUpperCase()}`;
  x.fillText(tag, 64, 120);

  // Grade badge.
  const grad = x.createLinearGradient(64, 170, 344, 450);
  grad.addColorStop(0, "#5c0a1c");
  grad.addColorStop(1, "#b3123a");
  roundRect(x, 64, 166, 280, 290, 32);
  x.fillStyle = grad;
  x.fill();
  x.fillStyle = "#f3bccb";
  x.font = font(20, 700);
  x.textAlign = "center";
  x.fillText("REPAYMENT GRADE", 204, 218);
  x.fillStyle = "#ffffff";
  x.font = font(s.grade.length > 2 ? 96 : 140, 850);
  x.fillText(s.grade, 204, 380);
  x.textAlign = "left";

  // Headline and stats.
  x.fillStyle = "#2a0710";
  x.font = font(44, 800);
  x.fillText(s.headline, 392, 214);
  s.stats.forEach((st, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const left = 392 + col * 250;
    const top = 262 + row * 108;
    roundRect(x, left, top, 232, 92, 18);
    x.fillStyle = "rgba(255,255,255,0.82)";
    x.fill();
    x.fillStyle = "#2a0710";
    x.font = font(36, 800);
    x.fillText(st.value, left + 20, top + 46);
    x.fillStyle = "#7a6468";
    x.font = font(17, 500);
    x.fillText(st.label, left + 20, top + 74);
  });

  // Footer.
  x.fillStyle = "#3b2a2e";
  x.font = font(20, 600);
  x.fillText(shortAddress(s.address), 64, 528);
  x.fillStyle = "#7a6468";
  x.font = font(17, 500);
  x.fillText(
    "Read from confirmed chain events. A record of past loans, not a credit rating.",
    64,
    564,
  );
}

/**
 * Share a passport: a branded image card of the record and its public link.
 * Everything on the card is read from the record shown on the page.
 */
export function SharePassport({
  c,
  address,
  network,
}: {
  c: Credit;
  address: string;
  network: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const share = useMemo(
    () => passportShare({ ...c, address: c.address || address }),
    [c, address],
  );
  const link = passportLink(window.location.origin, share.address);

  const open = async () => {
    dialog.current?.showModal();
    await document.fonts?.ready;
    if (!canvas.current) return;
    drawPassport(canvas.current, share, network);
    setImage(canvas.current.toDataURL("image/png"));
  };
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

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
      await navigator.share({
        title: "Credit passport",
        text: share.text,
        url: link,
      });
    } catch {
      // The user closed the share sheet.
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => void open()}
        className="dash-glass h-[40px] min-h-0 rounded-[16px] px-[18px] text-[15px]"
        data-testid="share-passport"
      >
        <Share2 aria-hidden="true" className="size-[18px]" />
        Share passport
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="share-title"
        className="m-auto max-h-[calc(100dvh-24px)] w-[min(92vw,720px)] overflow-y-auto rounded-[24px] border border-[color:var(--tc-f0d3db,#f0d3db)] bg-white p-0 text-[color:var(--tc-2a0d14)] backdrop:bg-black/40"
        data-testid="share-dialog"
      >
        <div className="flex items-center justify-between px-[22px] pt-[18px]">
          <h2 id="share-title" className="text-[20px] font-bold">
            Share your credit passport
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X aria-hidden="true" className="size-[20px]" />
          </Button>
        </div>
        <div className="px-[22px] pb-[22px]">
          <p className="text-[14.5px] text-[color:var(--tc-3a2a31)]">
            Lenders can check this record for themselves at the link. The card
            shows the same figures as this page.
          </p>
          <canvas ref={canvas} className="hidden" />
          {image ? (
            <img
              src={image}
              alt={`Credit passport card: grade ${share.grade}, ${share.headline}`}
              className="mt-[14px] w-full rounded-[16px] border border-[#f0d3db]"
              data-testid="share-image"
              data-grade={share.grade}
            />
          ) : (
            <div className="mt-[14px] aspect-[1200/630] w-full animate-pulse rounded-[16px] bg-[#fdf1f4]" />
          )}
          <p
            className="figures mt-[12px] rounded-[12px] bg-[#fdf3f6] px-[12px] py-[8px] text-[13px] break-all"
            data-testid="share-link"
          >
            {link}
          </p>
          <QrCodeBlock
            value={link}
            what="passport link"
            file={`credit-passport-qr-${share.address.slice(-8) || "record"}`}
            className="mt-[10px]"
            testId="passport-qr"
          />
          <div className="mt-[14px] flex flex-wrap gap-[10px]">
            <Button onClick={download} disabled={!image}>
              <Download aria-hidden="true" className="size-[18px]" />
              Download image
            </Button>
            <Button variant="secondary" onClick={copy}>
              {copied ? (
                <Check aria-hidden="true" className="size-[18px]" />
              ) : (
                <Copy aria-hidden="true" className="size-[18px]" />
              )}
              {copied ? "Link copied" : "Copy link"}
            </Button>
            {"share" in navigator ? (
              <Button variant="secondary" onClick={() => void native()}>
                <Share2 aria-hidden="true" className="size-[18px]" />
                Share
              </Button>
            ) : null}
          </div>
          <EmbedBadge record={c.borrower} address={share.address} />
          <InviteFriend address={share.address} />
        </div>
      </dialog>
    </>
  );
}
