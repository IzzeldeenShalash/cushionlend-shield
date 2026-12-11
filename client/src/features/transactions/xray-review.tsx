import type { Mismatch, XRay, XRayOutput } from "@cushionlend/shared/xray";
import { CircleAlert, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "../../components/ui/primitives";
import { ada } from "../../lib/format";

/** Preprod: Shelley began at slot 86400, unix 1655769600, one-second slots. */
export function slotTime(slot: number): string {
  return new Date((1655769600 + (slot - 86400)) * 1000)
    .toISOString()
    .replace(".000Z", "Z");
}

const short = (text: string, keep = 10) =>
  text.length > 2 * keep + 1
    ? `${text.slice(0, keep)}…${text.slice(-keep)}`
    : text;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 border-t border-line py-2.5 text-sm first:border-t-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function OutputLine({ out, own }: { out: XRayOutput; own: string }) {
  return (
    <li className="rounded-lg border border-line px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="figures font-medium">{ada(out.lovelace)}</span>
        {out.address === own ? (
          <Badge tone="success">Your wallet</Badge>
        ) : (
          <Badge tone="warning">External recipient</Badge>
        )}
      </div>
      <p className="figures mt-1 text-xs text-ink-muted" title={out.address}>
        {short(out.address, 16)}
      </p>
      {out.assets.length ? (
        <p className="mt-1 text-xs">{out.assets.length} token type(s)</p>
      ) : null}
      {out.datum ? (
        <p className="mt-1 text-xs">Carries a {out.datum.kind} datum</p>
      ) : null}
    </li>
  );
}

/** Everything the exact final body does, compared with what was approved. */
export function XRayReview({
  xray,
  mismatches,
  ownAddress,
}: {
  xray: XRay;
  mismatches: Mismatch[];
  ownAddress: string;
}) {
  const matches = mismatches.length === 0;
  return (
    <section aria-label="Transaction X-Ray" data-testid="xray">
      <div
        role="status"
        className={`mb-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm ${
          matches
            ? "bg-accent-soft text-accent-strong"
            : "bg-danger-soft text-danger"
        }`}
      >
        {matches ? (
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
        ) : (
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        )}
        <span>
          {matches
            ? "This exact transaction matches what you asked for. Signing is still your decision."
            : `This transaction differs from what you asked for in: ${mismatches.map((m) => m.field).join(", ")}. It cannot be signed.`}
        </span>
      </div>
      <dl>
        <Row label="Inputs spent">
          <ul className="space-y-1">
            {xray.inputs.map((i) => (
              <li
                key={`${i.txHash}#${i.outputIndex}`}
                className="figures text-xs"
                title={`${i.txHash}#${i.outputIndex}`}
              >
                {short(i.txHash)}#{i.outputIndex}
              </li>
            ))}
          </ul>
        </Row>
        <Row label="Outputs">
          <ul className="space-y-2">
            {xray.outputs.map((out, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: output order is the identity
              <OutputLine key={index} out={out} own={ownAddress} />
            ))}
          </ul>
        </Row>
        <Row label="Mint / burn">
          {xray.mint.length ? `${xray.mint.length} asset change(s)` : "None"}
        </Row>
        <Row label="Network fee">
          <span className="figures">{ada(xray.fee)}</span>
        </Row>
        <Row label="Collateral">
          {xray.collateral.length
            ? `${xray.collateral.length} input(s)`
            : "None (no scripts run)"}
        </Row>
        <Row label="Required signers">
          {xray.requiredSigners.length
            ? xray.requiredSigners.map((s) => short(s, 8)).join(", ")
            : "Only the input owner"}
        </Row>
        <Row label="Valid between">
          {xray.validity.lowerSlot !== undefined &&
          xray.validity.upperSlot !== undefined ? (
            <span className="figures text-xs">
              {slotTime(xray.validity.lowerSlot)} and{" "}
              {slotTime(xray.validity.upperSlot)}
              <br />
              slots {xray.validity.lowerSlot}–{xray.validity.upperSlot}
            </span>
          ) : (
            "Unbounded"
          )}
        </Row>
        <Row label="Other effects">
          {xray.withdrawals.length ||
          xray.certificates ||
          xray.governanceActions
            ? "Withdrawals, certificates or governance actions"
            : "None"}
        </Row>
        <Row label="Body hash">
          <span className="figures text-xs" data-testid="body-hash">
            {xray.bodyHash}
          </span>
        </Row>
      </dl>
    </section>
  );
}
