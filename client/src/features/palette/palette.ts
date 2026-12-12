/**
 * The command palette's commands and matching (Ctrl+K / Cmd+K). Pure: the
 * caller passes the screens (client/src/app/routes.ts SCREENS) and runs
 * the chosen command. What the user types is read in three ways:
 *
 * - a reference: an offer or commitment output (`<tx hash>#<index>`) opens
 *   the borrow screen; a 64-hex id opens that agreement, or checks it as a
 *   transaction hash on /check (both are offered, as both are 64 hex); a
 *   pasted explorer link works too;
 * - a fuzzy match against screen and action names (letters in order, with
 *   word starts and runs counting more);
 * - free text: search the protocol explorer for it, or ask the Shield
 *   Assistant with it as the question (the dock opens with it filled in;
 *   nothing is sent until the user sends it).
 */

export type PaletteScreen = { path: string; title: string; summary: string };

export type PaletteRun =
  | { type: "navigate"; path: string }
  | { type: "wallet" }
  | { type: "demo" }
  | { type: "ask"; question: string };

export type PaletteGroup = "Open" | "Screen" | "Action" | "Ask";

export type PaletteCommand = {
  key: string;
  group: PaletteGroup;
  label: string;
  hint: string;
  /** Extra words the fuzzy match also reads. */
  keywords?: string;
  run: PaletteRun;
};

/** Screens the router serves beside the listed SCREENS. */
export const EXTRA_SCREENS: readonly PaletteScreen[] = [
  {
    path: "/app/notifications",
    title: "Notifications",
    summary: "Your in-app inbox of reminders and confirmations.",
  },
  {
    path: "/app/xray",
    title: "Transaction X-Ray",
    summary: "Read any transaction's inputs, outputs and effects.",
  },
  {
    path: "/app/contracts",
    title: "Smart contracts",
    summary: "The protocol's validators, budgets and blueprint.",
  },
  {
    path: "/app/status",
    title: "Protocol status",
    summary: "Live service, index and network health.",
  },
  {
    path: "/check",
    title: "Check a transaction",
    summary: "Read what any transaction did, no wallet needed.",
  },
  {
    path: "/leaderboard",
    title: "Leaderboard",
    summary: "Opt-in public ranking of borrowers and protectors.",
  },
];

/** Most results the list shows. */
export const MAX_RESULTS = 40;

/** Lower case, accents dropped, spaces collapsed. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const wordStart = (text: string, i: number) =>
  i === 0 || /[\s\-_/·:(]/.test(text[i - 1] ?? "");

/**
 * How well `query` matches `text`: null when it does not; higher is
 * better. A substring beats a scattered match, and a start of the text or
 * of a word beats a middle. Otherwise each query letter must appear in
 * order, with consecutive letters and word starts scoring more and gaps
 * less.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = normalize(query);
  const t = normalize(text);
  if (!q) return 0;
  if (!t) return null;
  const at = t.indexOf(q);
  if (at >= 0)
    return (
      1000 +
      (at === 0 ? 400 : wordStart(t, at) ? 200 : 0) -
      Math.min(at, 50) -
      Math.min(t.length - q.length, 50)
    );
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, from);
    if (found < 0) return null;
    score += 10;
    if (found === previous + 1) score += 15;
    if (wordStart(t, found)) score += 20;
    score -= Math.min(found - from, 10);
    previous = found;
    from = found + 1;
  }
  return score;
}

/** The best score of a command: its label counts fully, other words less. */
export function commandScore(
  query: string,
  command: PaletteCommand,
): number | null {
  const label = fuzzyScore(query, command.label);
  const extra = fuzzyScore(
    query,
    `${command.hint} ${command.keywords ?? ""}`.trim(),
  );
  const scores = [label, extra === null ? null : Math.floor(extra * 0.6)];
  const found = scores.filter((s): s is number => s !== null);
  return found.length ? Math.max(...found) : null;
}

/** "21fe4fb1…56b9a2": a long hex id, shortened for reading. */
export const shortHex = (hex: string) =>
  hex.length > 20 ? `${hex.slice(0, 8)}…${hex.slice(-6)}` : hex;

export type Reference =
  | { kind: "output"; txHash: string; index: number; ref: string }
  | { kind: "hash"; hash: string };

/**
 * A pasted reference: `<64 hex>#<index>`, a 64-hex id or hash, or a link
 * that holds one (an explorer URL). Null for anything else.
 */
export function readReference(input: string): Reference | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const output = /^([0-9a-f]{64})#(\d{1,4})$/i.exec(text);
  if (output) {
    const txHash = (output[1] as string).toLowerCase();
    const index = Number(output[2]);
    return { kind: "output", txHash, index, ref: `${txHash}#${index}` };
  }
  if (/^[0-9a-f]{64}$/i.test(text))
    return { kind: "hash", hash: text.toLowerCase() };
  // A link: exactly one 64-hex run between separators.
  if (/^https?:\/\//i.test(text)) {
    const runs = text.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi) ?? [];
    if (runs.length === 1)
      return { kind: "hash", hash: (runs[0] as string).toLowerCase() };
  }
  return null;
}

/** Commands for a pasted reference, the likeliest first. */
export function referenceCommands(reference: Reference): PaletteCommand[] {
  if (reference.kind === "output")
    return [
      {
        key: `offer:${reference.ref}`,
        group: "Open",
        label: `Open offer ${shortHex(reference.txHash)}#${reference.index}`,
        hint: "Borrow screen for this lending offer",
        run: {
          type: "navigate",
          path: `/app/borrow/${encodeURIComponent(reference.ref)}`,
        },
      },
      {
        key: `tx:${reference.txHash}`,
        group: "Open",
        label: `Check transaction ${shortHex(reference.txHash)}`,
        hint: "What the transaction that made this output did",
        run: { type: "navigate", path: `/check?tx=${reference.txHash}` },
      },
    ];
  return [
    {
      key: `loan:${reference.hash}`,
      group: "Open",
      label: `Open agreement ${shortHex(reference.hash)}`,
      hint: "Terms, state and actions of this loan",
      run: { type: "navigate", path: `/app/loans/${reference.hash}` },
    },
    {
      key: `tx:${reference.hash}`,
      group: "Open",
      label: `Check transaction ${shortHex(reference.hash)}`,
      hint: "Read what this transaction did, in plain words",
      run: { type: "navigate", path: `/check?tx=${reference.hash}` },
    },
  ];
}

/**
 * Every screen a user can open directly: listed screens without route
 * parameters, then the extra ones, each path once.
 */
export function screenCommands(
  screens: readonly PaletteScreen[],
): PaletteCommand[] {
  const seen = new Set<string>();
  const out: PaletteCommand[] = [];
  for (const s of [...screens, ...EXTRA_SCREENS]) {
    if (s.path === "*" || s.path.includes(":") || seen.has(s.path)) continue;
    seen.add(s.path);
    out.push({
      key: `screen:${s.path}`,
      group: "Screen",
      label: s.path === "/" ? "Home" : s.title,
      hint: s.summary,
      keywords: s.path.replaceAll("/", " "),
      run: { type: "navigate", path: s.path },
    });
  }
  return out;
}

/** The quick actions, worded for the current wallet and demo state. */
export function actionCommands(state: {
  connected: boolean;
  demo: boolean;
}): PaletteCommand[] {
  return [
    {
      key: "action:wallet",
      group: "Action",
      label: state.connected ? "Open wallet" : "Connect wallet",
      hint: state.connected
        ? "Your wallet, its network check and the transaction review"
        : "Choose a CIP-30 wallet on Preprod",
      keywords: "wallet sign in login",
      run: { type: "wallet" },
    },
    {
      key: "action:demo",
      group: "Action",
      label: state.demo ? "Turn demo mode off" : "Turn demo mode on",
      hint: state.demo
        ? "Back to the real app; nothing of the demo is kept"
        : "A showcase account with made-up data; never signs",
      keywords: "demo showcase toggle",
      run: { type: "demo" },
    },
    {
      key: "action:assistant",
      group: "Action",
      label: "Open the Shield Assistant",
      hint: "Ask about the app, your loans or the protocol",
      keywords: "assistant ai help chat question",
      run: { type: "ask", question: "" },
    },
  ];
}

/**
 * What the palette lists for a query. Empty: the actions, then every
 * screen. Otherwise: commands for a pasted reference, then the fuzzy
 * matches best first, then searching the explorer and asking the
 * assistant with the text.
 */
export function paletteResults(
  query: string,
  commands: readonly PaletteCommand[],
): PaletteCommand[] {
  const text = query.trim();
  if (!text) return commands.slice(0, MAX_RESULTS);
  const reference = readReference(text);
  const found = reference ? referenceCommands(reference) : [];
  const ranked = commands
    .map((command, i) => ({ command, i, score: commandScore(text, command) }))
    .filter(
      (r): r is { command: PaletteCommand; i: number; score: number } =>
        r.score !== null,
    )
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((r) => r.command);
  const tail: PaletteCommand[] = [];
  if (!reference && text.length >= 2)
    tail.push({
      key: "search",
      group: "Open",
      label: `Find “${text}” in the explorer`,
      hint: "Loans, offers, transactions and addresses",
      run: {
        type: "navigate",
        path: `/app/explorer?q=${encodeURIComponent(text)}`,
      },
    });
  if (text.length >= 3)
    tail.push({
      key: "ask",
      group: "Ask",
      label: `Ask the Shield Assistant: “${text}”`,
      hint: "Opens the assistant with this question filled in",
      run: { type: "ask", question: text },
    });
  return [...found, ...ranked, ...tail].slice(0, MAX_RESULTS);
}

/** The next active row for a key, wrapping at both ends. */
export function moveActive(
  active: number,
  count: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End" | "PageDown" | "PageUp",
): number {
  if (count <= 0) return -1;
  switch (key) {
    case "ArrowDown":
      return active < 0 ? 0 : (active + 1) % count;
    case "ArrowUp":
      return active <= 0 ? count - 1 : active - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "PageDown":
      return Math.min(count - 1, Math.max(active, 0) + 5);
    case "PageUp":
      return Math.max(0, active - 5);
  }
}
