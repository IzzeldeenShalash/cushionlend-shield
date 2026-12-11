/** Shown when the public build configuration is missing or invalid. */
export default function ConfigError({ message }: { message: string }) {
  return (
    <main
      id="main"
      data-testid="config-error"
      className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-8"
    >
      <h1 className="text-2xl font-semibold">This build is not configured</h1>
      <p className="text-ink-muted">
        The app cannot start because its public network settings are invalid. It
        only supports the Preprod testnet or a local devnet, served through a
        same-origin API path.
      </p>
      <p
        role="alert"
        className="rounded-[var(--radius-card)] border border-danger/30 bg-danger-soft p-4 text-sm text-danger"
      >
        {message}
      </p>
      <p className="text-sm text-ink-muted">
        Set <code className="font-mono">VITE_APP_NETWORK</code> and{" "}
        <code className="font-mono">VITE_API_BASE</code> in the repository
        <code className="font-mono"> .env</code>, then rebuild.
      </p>
    </main>
  );
}
