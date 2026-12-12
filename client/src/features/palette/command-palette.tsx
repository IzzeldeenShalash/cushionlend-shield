import * as Dialog from "@radix-ui/react-dialog";
import {
  type ArrowRight,
  Command,
  CornerDownLeft,
  FileSearch,
  LayoutGrid,
  MessageCircle,
  Zap,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { SCREENS } from "../../app/routes";
import { cn } from "../../lib/cn";
import { openAssistant } from "../assistant/open";
import { enterDemo, exitDemo, isDemo } from "../demo/demo-mode";
import { useWallet } from "../wallet/wallet-context";
import { openWalletPanel } from "../wallet/wallet-panel";
import {
  actionCommands,
  moveActive,
  type PaletteCommand,
  type PaletteGroup,
  paletteResults,
  screenCommands,
} from "./palette";

const OPEN_EVENT = "shield:open-palette";

/** Opens the command palette (the header's "Jump to" button). */
export function openPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** "⌘K" on Apple systems, "Ctrl K" elsewhere. */
export function shortcutLabel() {
  if (typeof navigator === "undefined") return "Ctrl K";
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
    ? "⌘K"
    : "Ctrl K";
}

const GROUP_ICON: Record<PaletteGroup, typeof ArrowRight> = {
  Open: FileSearch,
  Screen: LayoutGrid,
  Action: Zap,
  Ask: MessageCircle,
};

/**
 * The command palette: Ctrl+K or Cmd+K anywhere in the app, or the header
 * button. An accessible combobox in a modal dialog: type to filter, arrows
 * to move, Enter to run, Escape to close; focus stays in the dialog and
 * returns where it was. It opens screens, offers, agreements and
 * transactions, connects the wallet, switches demo mode, and opens the
 * Shield Assistant with the typed question filled in (never sent).
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const { state } = useWallet();
  const connected = state.status === "connected";
  const titleId = useId();
  const listId = useId();
  const optionId = (i: number) => `${listId}-o${i}`;
  const input = useRef<HTMLInputElement>(null);
  /** Where focus goes on close, when a command moved it elsewhere. */
  const handedOff = useRef(false);
  // The palette has no Radix trigger, so it returns focus itself.
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const remember = () => {
      returnTo.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setOpen((o) => {
          if (!o) remember();
          return !o;
        });
      }
    };
    const onOpen = () => {
      remember();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  const commands = useMemo(
    () => [
      ...actionCommands({ connected, demo: isDemo() }),
      ...screenCommands(SCREENS),
    ],
    [connected],
  );
  const results = useMemo(
    () => paletteResults(query, commands),
    [query, commands],
  );
  const current = Math.min(active, results.length - 1);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the active row resets with each new query
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    if (current >= 0)
      document
        .getElementById(optionId(current))
        ?.scrollIntoView({ block: "nearest" });
  });

  const change = (next: boolean) => {
    if (next && !open)
      returnTo.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    setOpen(next);
    if (!next) {
      setQuery("");
      setActive(0);
    }
  };

  const run = (command: PaletteCommand | undefined) => {
    if (!command) return;
    const { run: what } = command;
    if (what.type === "navigate") {
      change(false);
      navigate(what.path);
    } else if (what.type === "wallet") {
      handedOff.current = true;
      change(false);
      setTimeout(openWalletPanel, 0);
    } else if (what.type === "demo") {
      change(false);
      if (isDemo()) exitDemo();
      else enterDemo();
    } else {
      handedOff.current = true;
      change(false);
      // After the dialog lets go of focus, so the assistant's box keeps it.
      setTimeout(() => openAssistant(what.question || undefined), 0);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const key = event.key;
    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "PageDown" ||
      key === "PageUp" ||
      ((key === "Home" || key === "End") && event.ctrlKey)
    ) {
      event.preventDefault();
      setActive((a) =>
        moveActive(
          Math.min(a, results.length - 1),
          results.length,
          key as Parameters<typeof moveActive>[2],
        ),
      );
    } else if (key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      run(results[current]);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[color:var(--tc-2a0d14)]/30 backdrop-blur-sm" />
        <Dialog.Content
          aria-labelledby={titleId}
          aria-modal="true"
          data-testid="command-palette"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (handedOff.current) {
              handedOff.current = false;
              return;
            }
            const back = returnTo.current;
            returnTo.current = null;
            if (back?.isConnected) back.focus();
          }}
          className="cl-dash fixed top-[max(12px,10vh)] left-1/2 z-50 flex max-h-[min(620px,calc(100dvh-24px))] w-[min(640px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-[22px] border border-white/70 bg-white/95 shadow-[0_24px_60px_rgb(60_20_40/0.25)]"
        >
          <Dialog.Title id={titleId} className="sr-only">
            Jump to a screen, agreement or action
          </Dialog.Title>
          <Dialog.Description className="sr-only">
            Type a screen name, an action, an offer reference, an agreement id
            or a transaction hash. Use the up and down arrows to choose and
            Enter to open. Escape closes.
          </Dialog.Description>
          <div className="flex items-center gap-[12px] border-b border-[color:var(--tc-f0e2e8)] px-[18px]">
            <Command
              aria-hidden="true"
              className="size-[19px] shrink-0 text-[color:var(--tc-b3123a)]"
            />
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-label="Jump to"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                current >= 0 ? optionId(current) : undefined
              }
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Screen, action, offer, agreement or tx hash…"
              data-testid="palette-input"
              className="h-[58px] min-w-0 flex-1 bg-transparent text-[16px] text-[color:var(--tc-2a0d14)] outline-none placeholder:text-[color:var(--tc-6a5560)]"
            />
            <Dialog.Close asChild>
              <button
                type="button"
                className="shrink-0 rounded-[8px] border border-[color:var(--tc-f0e2e8)] px-[8px] py-[3px] text-[12px] font-semibold text-[color:var(--tc-5a464e)] hover:bg-[color:var(--tc-f7eef2)]"
              >
                Close
              </button>
            </Dialog.Close>
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="Results"
            data-testid="palette-results"
            className="min-h-0 flex-1 overflow-y-auto p-[8px]"
          >
            {results.map((command, i) => {
              const Icon = GROUP_ICON[command.group];
              const selected = i === current;
              return (
                // The input keeps focus and points at the active option
                // (aria-activedescendant); arrows and Enter are handled
                // there, and a press on an option never takes focus.
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard is handled by the combobox input
                <div
                  key={command.key}
                  id={optionId(i)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  data-key={command.key}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => {
                    if (!selected) setActive(i);
                  }}
                  onClick={() => run(command)}
                  className={cn(
                    "flex cursor-pointer items-center gap-[12px] rounded-[14px] px-[12px] py-[9px]",
                    selected
                      ? "bg-[color:var(--tc-fde8ec)]"
                      : "hover:bg-[color:var(--tc-f7eef2)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-[32px] shrink-0 place-items-center rounded-[10px]",
                      selected
                        ? "dash-accent text-white"
                        : "bg-[color:var(--tc-f7eef2)] text-[color:var(--tc-a3112e)]",
                    )}
                  >
                    <Icon className="size-[16px]" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14.5px] font-semibold text-[color:var(--tc-2a0d14)]">
                      {command.label}
                    </span>
                    <span className="truncate text-[12.5px] text-[color:var(--tc-5a464e)]">
                      {command.hint}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11.5px] font-semibold text-[color:var(--tc-5a464e)] max-sm:hidden">
                    {command.group}
                  </span>
                  {selected ? (
                    <CornerDownLeft
                      aria-hidden="true"
                      className="size-[15px] shrink-0 text-[color:var(--tc-a3112e)] max-sm:hidden"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          {results.length === 0 ? (
            <p className="px-[20px] pb-[16px] text-[14px] text-[color:var(--tc-5a464e)]">
              Nothing matches. Try a screen name such as “market”, or paste an
              agreement id or transaction hash.
            </p>
          ) : null}
          <p role="status" className="sr-only" data-testid="palette-count">
            {results.length === 1 ? "1 result" : `${results.length} results`}
          </p>
          <p className="flex flex-wrap gap-x-[14px] gap-y-1 border-t border-[color:var(--tc-f0e2e8)] px-[18px] py-[9px] text-[12px] text-[color:var(--tc-5a464e)] max-sm:hidden">
            <span>↑ ↓ to choose</span>
            <span>Enter to open</span>
            <span>Esc to close</span>
            <span className="ml-auto">You sign every transaction</span>
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The header's palette button: for touch, and to show the shortcut. */
export function PaletteButton({ className }: { className?: string }) {
  const [keys, setKeys] = useState("Ctrl K");
  useEffect(() => setKeys(shortcutLabel()), []);
  return (
    <button
      type="button"
      onClick={openPalette}
      aria-keyshortcuts="Control+K Meta+K"
      aria-haspopup="dialog"
      title={`Jump to anything (${keys})`}
      data-testid="palette-open"
      className={cn(
        "dash-tile relative flex h-[30px] shrink-0 items-center gap-[6px] rounded-[9px] px-[9px] text-[13.5px] font-semibold text-[color:var(--tc-2a1218)] hover:bg-white",
        className,
      )}
    >
      <Command aria-hidden="true" className="size-[14px]" />
      <span>
        Jump to<span className="sr-only"> a screen, agreement or action</span>
      </span>
      <span
        aria-hidden="true"
        className="font-sans text-[12.5px] text-[color:var(--tc-5a464e)] max-sm:hidden"
      >
        {keys}
      </span>
    </button>
  );
}
