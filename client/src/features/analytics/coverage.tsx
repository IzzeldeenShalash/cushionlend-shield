import type { Coverage } from "./model";

/** What the figures cover: complete or not, and any rollback since the start. */
export function CoverageNote({ coverage }: { coverage: Coverage }) {
  return (
    <div
      role={coverage.complete ? "note" : "alert"}
      data-testid="coverage"
      data-complete={coverage.complete}
      className={`rounded-lg px-3 py-2 text-sm ${coverage.complete ? "bg-canvas text-ink-muted border border-line" : "bg-warning-soft text-warning"}`}
    >
      <p data-testid="coverage-label">{coverage.label}</p>
      <p className="figures text-xs">
        Indexed to block {coverage.indexedHeight ?? "—"} of tip{" "}
        {coverage.tipHeight ?? "—"}; coverage starts at block{" "}
        {coverage.coverageStartHeight ?? "—"}.
      </p>
      {coverage.rollbacks > 0 && coverage.lastRollback ? (
        <p data-testid="rollback-note" className="text-xs">
          {coverage.rollbacks} block(s) were rolled back since coverage start
          (last at block {coverage.lastRollback.height}, rejoined at{" "}
          {coverage.lastRollback.rejoinHeight}). Figures reflect the rebuilt
          index.
        </p>
      ) : null}
    </div>
  );
}
