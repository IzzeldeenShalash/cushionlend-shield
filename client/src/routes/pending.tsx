import { Clock } from "lucide-react";
import { Link } from "react-router";
import type { ScreenRoute } from "../app/routes";
import { EmptyState } from "../components/status";
import { Button } from "../components/ui/button";

/**
 * Shell for a screen whose data connection arrives in a later build stage.
 * It deliberately shows no figures: nothing is displayed until it can be read
 * from verified chain state.
 */
export default function PendingScreen({ screen }: { screen: ScreenRoute }) {
  return (
    <div className="flex flex-col gap-6" data-screen-stage={screen.stage}>
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          {screen.title}
        </h1>
        <p className="text-ink-muted">{screen.summary}</p>
      </header>
      <EmptyState
        title="Not available in this build yet"
        icon={<Clock aria-hidden="true" className="size-6" />}
        action={
          <Button asChild variant="secondary">
            <Link to="/docs">Read how the protocol works</Link>
          </Button>
        }
      >
        This screen is part of the planned release. It will show only data read
        from the ledger and its verified index, so it stays empty rather than
        display example figures.
      </EmptyState>
    </div>
  );
}
