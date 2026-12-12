import { Download, QrCode as QrIcon } from "lucide-react";
import { useMemo } from "react";
import { cn } from "../../lib/cn";
import { encodeQr, type QrCode, QUIET_ZONE, qrPath, qrSvg } from "./qr";

/** Pixels per module in the downloaded PNG. */
const PNG_SCALE = 10;

function save(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

function downloadPng(code: QrCode, name: string) {
  const side = (code.size + 2 * QUIET_ZONE) * PNG_SCALE;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const x = canvas.getContext("2d");
  if (!x) return;
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, side, side);
  x.fillStyle = "#000000";
  code.modules.forEach((row, r) => {
    row.forEach((dark, c) => {
      if (dark)
        x.fillRect(
          (c + QUIET_ZONE) * PNG_SCALE,
          (r + QUIET_ZONE) * PNG_SCALE,
          PNG_SCALE,
          PNG_SCALE,
        );
    });
  });
  save(canvas.toDataURL("image/png"), `${name}.png`);
}

function downloadSvg(code: QrCode, value: string, name: string) {
  const blob = new Blob([qrSvg(code, { title: value })], {
    type: "image/svg+xml",
  });
  const url = URL.createObjectURL(blob);
  save(url, `${name}.svg`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const SMALL =
  "inline-flex h-[34px] items-center gap-[6px] rounded-[11px] border border-[#f0d3db] bg-white px-[10px] text-[13.5px] font-semibold text-[color:var(--tc-2a0d14)] hover:bg-[#fdf3f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tc-a3112e)]";

/**
 * A QR code of a link, drawn as SVG with its quiet zone, with PNG and SVG
 * downloads. `what` names the link for screen readers and the buttons
 * ("passport link"); `file` is the download name without extension.
 */
export function QrCodeBlock({
  value,
  what,
  file,
  className,
  testId = "qr-code",
}: {
  value: string;
  what: string;
  file: string;
  className?: string;
  testId?: string;
}) {
  const code = useMemo(() => {
    try {
      return encodeQr(value);
    } catch {
      return null;
    }
  }, [value]);
  if (!code)
    return (
      <p
        className={cn("text-[13px] text-[color:var(--tc-5a464e)]", className)}
        data-testid={testId}
        data-error="too-long"
      >
        This link is too long for a QR code here; copy the link instead.
      </p>
    );
  const side = code.size + 2 * QUIET_ZONE;
  return (
    <figure
      className={cn(
        "flex flex-wrap items-center gap-[14px] rounded-[14px] bg-[#fdf3f6] p-[10px]",
        className,
      )}
      data-testid={testId}
      data-value={value}
      data-version={code.version}
      data-modules={code.size}
    >
      <svg
        role="img"
        aria-label={`QR code of the ${what}: ${value}`}
        viewBox={`0 0 ${side} ${side}`}
        shapeRendering="crispEdges"
        className="size-[132px] shrink-0 rounded-[8px] bg-white"
        data-testid={`${testId}-svg`}
      >
        <rect width={side} height={side} fill="#ffffff" />
        <path fill="#000000" d={qrPath(code)} />
      </svg>
      <figcaption className="flex min-w-[160px] flex-1 flex-col gap-[8px] text-[13.5px] text-[color:var(--tc-3a2a31)]">
        <span className="flex items-center gap-[6px] font-semibold text-[color:var(--tc-2a0d14)]">
          <QrIcon aria-hidden="true" className="size-[16px]" />
          Scan to open the {what}
        </span>
        <span className="flex flex-wrap gap-[8px]">
          <button
            type="button"
            className={SMALL}
            onClick={() => downloadPng(code, file)}
          >
            <Download aria-hidden="true" className="size-[15px]" />
            Download QR (PNG)
            <span className="sr-only"> of the {what}</span>
          </button>
          <button
            type="button"
            className={SMALL}
            onClick={() => downloadSvg(code, value, file)}
          >
            <Download aria-hidden="true" className="size-[15px]" />
            Download QR (SVG)
            <span className="sr-only"> of the {what}</span>
          </button>
        </span>
      </figcaption>
    </figure>
  );
}
