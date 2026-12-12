import { Download, Tags, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { GlassPanel, PanelHead } from "../../components/screen";
import { Button } from "../../components/ui/button";
import {
  exportLabels,
  importLabels,
  importSummary,
  LABELS_MAX,
  labelsFileName,
  shortSubject,
} from "./labels";
import { useLabels } from "./use-labels";

/**
 * Settings: the connected wallet's address labels, with export to and
 * import from a JSON file. Labels never leave the browser otherwise.
 */
export function LabelsPanel() {
  const labels = useLabels();
  const file = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const entries = [...labels.book].sort(([, a], [, b]) => a.localeCompare(b));

  const download = () => {
    const blob = new Blob([exportLabels(labels.book, labels.network)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = labelsFileName(labels.network);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus({
      tone: "ok",
      text: `Exported ${entries.length} ${entries.length === 1 ? "label" : "labels"}.`,
    });
  };
  const read = async (f: File | undefined) => {
    if (!f) return;
    const result = importLabels(labels.book, await f.text(), labels.network);
    if (!result.ok) {
      setStatus({ tone: "error", text: result.error });
      return;
    }
    const problem = labels.replace(result.book);
    setStatus(
      problem
        ? { tone: "error", text: problem }
        : { tone: "ok", text: `Imported: ${importSummary(result)}` },
    );
  };

  return (
    <GlassPanel aria-labelledby="labels-title" data-testid="labels-panel">
      <PanelHead id="labels-title" icon={Tags}>
        Address Labels
      </PanelHead>
      <p className="mt-[2px] text-[14px] text-[color:var(--tc-5a464e)]">
        Names you give counterparties, shown beside their addresses. Stored only
        in this browser, for this wallet and network; up to {LABELS_MAX}.
      </p>
      {!labels.key ? (
        <p className="mt-2 text-sm">Connect a wallet to keep labels.</p>
      ) : (
        <>
          {entries.length === 0 ? (
            <p className="mt-2 text-sm" data-testid="labels-empty">
              No labels yet. Use Label beside an address on an agreement, a
              notification or a passport.
            </p>
          ) : (
            <ul className="mt-2 flex flex-col" data-testid="labels-list">
              {entries.map(([subject, label]) => (
                <li
                  key={subject}
                  data-subject={subject}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--tc-f0e2e8)] py-[7px] text-[14.5px]"
                >
                  <span className="min-w-0">
                    <span className="font-semibold break-words">{label}</span>{" "}
                    <span className="figures text-[13px] text-[color:var(--tc-5a464e)]">
                      {shortSubject(subject)}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    className="h-[30px] min-h-0 px-[10px] text-[13.5px]"
                    onClick={() => {
                      labels.remove(subject);
                      setStatus({ tone: "ok", text: `Deleted “${label}”.` });
                    }}
                  >
                    Delete label
                    <span className="sr-only"> {label}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-[10px]">
            <Button
              variant="secondary"
              onClick={download}
              disabled={entries.length === 0}
            >
              <Download aria-hidden="true" className="size-4" />
              Export labels
            </Button>
            <Button variant="secondary" onClick={() => file.current?.click()}>
              <Upload aria-hidden="true" className="size-4" />
              Import labels
            </Button>
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-label="Labels file to import"
              data-testid="labels-import"
              onChange={(e) => {
                void read(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </>
      )}
      <p
        role="status"
        data-testid="labels-status"
        className={
          status?.tone === "error"
            ? "mt-2 min-h-[20px] text-[13.5px] font-medium text-[color:var(--tc-9c0c28,#9c0c28)]"
            : "mt-2 min-h-[20px] text-[13.5px] text-[color:var(--tc-5a464e)]"
        }
      >
        {status?.text ?? ""}
      </p>
    </GlassPanel>
  );
}
