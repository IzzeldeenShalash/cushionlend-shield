import { Pencil, Tag } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { LABEL_MAX, labelOf, normalizeSubject, shortSubject } from "./labels";
import { useLabels } from "./use-labels";

const SMALL =
  "inline-flex h-[28px] items-center gap-[5px] rounded-[9px] border border-[color:var(--tc-f0d3db,#f0d3db)] bg-white/80 px-[8px] text-[13px] font-semibold text-[color:var(--tc-a3112e)] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[color:var(--tc-a3112e)]";

/**
 * Read-only: the user's label (if any) and the short address, as text, for
 * sentences that already have a Label control elsewhere on the screen.
 */
export function AddressName({ subject }: { subject: string }) {
  const labels = useLabels();
  const normal = normalizeSubject(subject) ?? subject;
  const label =
    labels.own !== null && labels.own === normal
      ? "You"
      : labelOf(labels.book, normal);
  const short = shortSubject(normal);
  return (
    <span data-testid="address-name" data-subject={normal}>
      {label ? (
        <>
          <span className="font-semibold">{label}</span>{" "}
          <span className="figures">({short})</span>
        </>
      ) : (
        <span className="figures">{short}</span>
      )}
    </span>
  );
}

/**
 * A counterparty's address or key hash, short, with the user's own label
 * beside it (never instead of it) and a small control to set the label.
 * Without a connected wallet it shows the short address only.
 */
export function AddressLabel({
  subject,
  who,
  className,
}: {
  subject: string;
  /** Who this is, for the editor's field name, e.g. "borrower". */
  who?: string;
  className?: string;
}) {
  const labels = useLabels();
  const id = useId();
  const normal = normalizeSubject(subject) ?? subject;
  const short = shortSubject(normal);
  const self = labels.own !== null && labels.own === normal;
  const label = self ? null : labelOf(labels.book, normal);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const reopened = useRef(false);

  useEffect(() => {
    if (!editing && reopened.current) {
      reopened.current = false;
      toggle.current?.focus();
    }
  }, [editing]);

  const open = () => {
    setDraft(label ?? "");
    setError(null);
    setEditing(true);
  };
  const close = () => {
    reopened.current = true;
    setEditing(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problem = labels.set(normal, draft);
    if (problem) setError(problem);
    else close();
  };
  const remove = () => {
    labels.remove(normal);
    close();
  };
  const name = `${who ? `the ${who} ` : ""}${short}`;

  return (
    <span
      className={cn(
        "inline-flex max-w-full flex-wrap items-center justify-end gap-[6px] text-left align-middle",
        className,
      )}
      data-testid="address-label"
      data-subject={normal}
      data-label={label ?? ""}
      data-self={self ? "true" : undefined}
    >
      {self ? (
        <span className="rounded-[7px] bg-[color:var(--tc-f9dfe7,#f9dfe7)] px-[7px] py-[1px] text-[13.5px] font-semibold text-[color:var(--tc-7a0c22,#7a0c22)]">
          You
        </span>
      ) : null}
      {label ? (
        <span
          className="inline-flex max-w-[22ch] items-center gap-[4px] truncate rounded-[7px] bg-[color:var(--tc-f9dfe7,#f9dfe7)] px-[7px] py-[1px] text-[13.5px] font-semibold text-[color:var(--tc-7a0c22,#7a0c22)]"
          title={label}
          data-testid="label-text"
        >
          <Tag aria-hidden="true" className="size-[13px] shrink-0" />
          <span className="truncate">{label}</span>
        </span>
      ) : null}
      <span id={id} className="figures" title={normal}>
        {short}
      </span>
      {labels.key && !self && !editing ? (
        <button
          ref={toggle}
          type="button"
          className={SMALL}
          aria-describedby={id}
          onClick={open}
        >
          {label ? (
            <Pencil aria-hidden="true" className="size-[13px]" />
          ) : (
            <Tag aria-hidden="true" className="size-[13px]" />
          )}
          {label ? "Edit label" : "Label"}
        </button>
      ) : null}
      {editing ? (
        <form
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
          className="flex w-full flex-wrap items-center justify-end gap-[6px]"
          data-testid="label-editor"
        >
          <input
            // biome-ignore lint/a11y/noAutofocus: the editor opens on request and takes focus.
            autoFocus
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            maxLength={LABEL_MAX * 2}
            aria-label={`Label for ${name}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            placeholder="e.g. Ali – lender"
            className="h-[32px] w-[200px] max-w-full min-w-0 rounded-[10px] border border-[color:var(--tc-f0d3db,#f0d3db)] bg-white px-[10px] text-[14px] font-medium text-[color:var(--tc-1e0a10)] outline-none focus:outline-2 focus:outline-[color:var(--tc-a3112e)]"
          />
          <button type="submit" className={SMALL}>
            Save label
          </button>
          <button type="button" className={SMALL} onClick={close}>
            Cancel
          </button>
          {label ? (
            <button type="button" className={SMALL} onClick={remove}>
              Delete label
            </button>
          ) : null}
          {error ? (
            <span
              id={`${id}-error`}
              role="alert"
              className="w-full text-right text-[13px] font-medium text-[color:var(--tc-9c0c28,#9c0c28)]"
            >
              {error}
            </span>
          ) : (
            <span
              id={`${id}-hint`}
              className="w-full text-right text-[12.5px] font-normal text-[color:var(--tc-5a464e)]"
            >
              Kept only in this browser, for this wallet. Up to {LABEL_MAX}{" "}
              characters.
            </span>
          )}
        </form>
      ) : null}
    </span>
  );
}
