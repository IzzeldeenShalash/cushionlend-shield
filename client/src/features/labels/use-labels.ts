import { useCallback, useSyncExternalStore } from "react";
import { useClientConfig } from "../../app/config-context";
import { ownerOf } from "../market/model";
import { useWallet } from "../wallet/wallet-context";
import {
  type LabelBook,
  labelsKey,
  parseBook,
  removeLabel,
  serializeBook,
  setLabel,
} from "./labels";

/** Fired on this tab when labels change; other tabs get "storage". */
const EVENT = "shield-labels";
const EMPTY: LabelBook = new Map();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The parsed book per key, kept while its stored text is unchanged. */
const cache = new Map<string, { raw: string | null; book: LabelBook }>();

function snapshot(key: string | null): LabelBook {
  if (!key) return EMPTY;
  const raw = read(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.book;
  const book = parseBook(raw);
  cache.set(key, { raw, book });
  return book;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function write(key: string, book: LabelBook): string | null {
  try {
    if (book.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, serializeBook(book));
  } catch {
    return "This browser would not save the label.";
  }
  window.dispatchEvent(new Event(EVENT));
  return null;
}

/**
 * The connected wallet's labels on this network. Without a wallet there
 * is no book to write to (`key` is null) and nothing is labelled.
 */
export function useLabels() {
  const { network } = useClientConfig();
  const { state } = useWallet();
  const key =
    state.status === "connected"
      ? labelsKey(network, state.snapshot.changeAddress)
      : null;
  let own: string | null = null;
  if (state.status === "connected")
    try {
      own = ownerOf(state.snapshot);
    } catch {
      own = null;
    }
  const book = useSyncExternalStore(
    subscribe,
    () => snapshot(key),
    () => EMPTY,
  );
  /** Set a label; returns the reason it was refused, or null. */
  const set = useCallback(
    (subject: string, label: string): string | null => {
      if (!key) return "Connect a wallet to keep labels.";
      const change = setLabel(snapshot(key), subject, label);
      return change.ok ? write(key, change.book) : change.error;
    },
    [key],
  );
  const remove = useCallback(
    (subject: string) => {
      if (key) write(key, removeLabel(snapshot(key), subject));
    },
    [key],
  );
  const replace = useCallback(
    (next: LabelBook) => (key ? write(key, next) : null),
    [key],
  );
  return { key, network, own, book, set, remove, replace };
}
