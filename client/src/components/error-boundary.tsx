import { Component, type ReactNode } from "react";

type State = { errorId: string | null };

/** Catches render failures and shows a safe recovery screen with an error ID. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { errorId: null };

  static getDerivedStateFromError(): State {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    return {
      errorId: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
        "",
      ),
    };
  }

  render() {
    if (!this.state.errorId) return this.props.children;
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-8">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p className="text-ink-muted">
          This screen failed to load. No transaction was signed or submitted.
          Error ID <code className="font-mono">{this.state.errorId}</code>.
        </p>
        <a className="font-medium text-accent underline" href="/">
          Return to the start page
        </a>
      </main>
    );
  }
}
