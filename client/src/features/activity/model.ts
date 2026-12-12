export {
  type ActivityLoan,
  buildNotifications,
  type Notification,
  type Role,
} from "./notifications";
export {
  mergeNotifications,
  type ProtectedLoan,
  reserveReturned,
} from "./reserve-returned";

/* Local state: read/dismiss marks and the watch list (public IDs only). */
export const STATE_KEY = "shield.activity.state.v1";
export const WATCH_KEY = "shield.activity.watch.v1";
export const REMINDERS_KEY = "shield.pref.reminders";
const MAX_MARKS = 500;
const MAX_WATCH = 20;
const HEX64 = /^[a-f0-9]{64}$/;

export type Marks = { read: string[]; dismissed: string[] };

function load<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const v: unknown = JSON.parse(raw);
    return valid(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is optional; marks then last for the session.
  }
}

const isIdList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string" && x.length <= 200);

export const loadMarks = (): Marks =>
  load<Marks>(
    STATE_KEY,
    { read: [], dismissed: [] },
    (v): v is Marks =>
      typeof v === "object" &&
      v !== null &&
      isIdList((v as Marks).read) &&
      isIdList((v as Marks).dismissed),
  );
export const saveMarks = (m: Marks) =>
  save(STATE_KEY, {
    read: m.read.slice(-MAX_MARKS),
    dismissed: m.dismissed.slice(-MAX_MARKS),
  });

export const loadWatch = (): string[] =>
  load<string[]>(
    WATCH_KEY,
    [],
    (v): v is string[] =>
      Array.isArray(v) &&
      v.every((x) => typeof x === "string" && HEX64.test(x)),
  );
export const saveWatch = (ids: string[]) =>
  save(
    WATCH_KEY,
    [...new Set(ids.filter((x) => HEX64.test(x)))].slice(0, MAX_WATCH),
  );

export const loadReminders = () =>
  load<boolean>(
    REMINDERS_KEY,
    true,
    (v): v is boolean => typeof v === "boolean",
  );
export const saveReminders = (on: boolean) => save(REMINDERS_KEY, on);
