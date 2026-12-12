/**
 * A Risk Lab scenario as URL query parameters, and back.
 *
 * The link carries every model input exactly as typed (display units) and
 * the stress test's own price shocks, so it reopens the Lab with identical
 * results. Reading a link applies the Lab's own rules: each value must pass
 * the check the Lab applies to typed inputs (toLabInput), the protector
 * count is clamped to the Lab's 0 to 3, and the stress test keeps its last
 * two shocks, as it does when they are typed. A value that fails falls back
 * to the example's and is named in a note; numbers are never clamped,
 * since the Lab reports a bound instead of clamping it.
 */
import {
  DEFAULT_INPUTS,
  type Inputs,
  NEW_PROTECTOR,
  type ProtectorInput,
  toLabInput,
} from "./model.js";

/** The stress test's price-shock rule: −99.9 to 99 percent, one decimal. */
export function parseShock(text: string): number | null {
  const v = Number(text);
  if (!/^-?\d{1,2}(\.\d)?$/.test(text.trim()) || v <= -100 || v > 99)
    return null;
  return v;
}

/** The stress test's custom shocks after one more: distinct, last two. */
export const addShock = (shocks: readonly number[], v: number) =>
  [...shocks.filter((x) => x !== v), v].slice(-2);

export const MAX_PROTECTORS = 3;
export const MAX_SHOCKS = 2;

type Scalar = Exclude<keyof Inputs, "protectors">;
type ProtectorField = keyof ProtectorInput;

/** Query parameter of each scalar input. */
export const SCALAR_PARAMS: Record<Scalar, string> = {
  principal: "principal",
  debt: "debt",
  decimals: "decimals",
  collateralAda: "collateral",
  adaPrice: "adaPrice",
  tokenPrice: "tokenPrice",
  haircut: "haircut",
  probability: "probability",
  termDays: "term",
};
const PROTECTOR_FIELDS: ProtectorField[] = ["reserve", "premium", "costs"];
export const PROTECTORS_PARAM = "protectors";
export const SHOCK_PARAM = "shock";
/** e.g. reserve1, premium2, costs3 (1-based, as the Lab labels them). */
export const protectorParam = (field: ProtectorField, n: number) =>
  `${field}${n + 1}`;

const LABEL: Record<Scalar, string> = {
  principal: "Principal",
  debt: "Remaining debt",
  decimals: "Settlement asset decimals",
  collateralAda: "Collateral",
  adaPrice: "ADA price",
  tokenPrice: "Settlement asset price",
  haircut: "Sale haircut",
  probability: "Default probability",
  termDays: "Term",
};
const PROTECTOR_LABEL: Record<ProtectorField, string> = {
  reserve: "reserve",
  premium: "premium",
  costs: "costs",
};

/** Every parameter a scenario link may carry. */
export function scenarioParams(): string[] {
  return [
    ...Object.values(SCALAR_PARAMS),
    PROTECTORS_PARAM,
    ...Array.from({ length: MAX_PROTECTORS }, (_, n) =>
      PROTECTOR_FIELDS.map((f) => protectorParam(f, n)),
    ).flat(),
    SHOCK_PARAM,
  ];
}

/**
 * The scenario's query parameters: every input as typed, the protector
 * count, each protector's fields and each custom shock (in order).
 */
export function encodeScenario(
  inputs: Inputs,
  shocks: readonly number[] = [],
): [string, string][] {
  const p: [string, string][] = [];
  for (const [k, name] of Object.entries(SCALAR_PARAMS) as [Scalar, string][])
    p.push([name, inputs[k]]);
  p.push([PROTECTORS_PARAM, String(inputs.protectors.length)]);
  inputs.protectors.forEach((x, n) => {
    for (const f of PROTECTOR_FIELDS) p.push([protectorParam(f, n), x[f]]);
  });
  for (const s of shocks) p.push([SHOCK_PARAM, String(s)]);
  return p;
}

/** What decoding reads of a query (URLSearchParams has it). */
export type QueryLike = {
  has(name: string): boolean;
  get(name: string): string | null;
  getAll(name: string): string[];
};

/** A query from parameter pairs, e.g. those encodeScenario returns. */
export function queryOf(pairs: readonly (readonly [string, string])[]) {
  return {
    has: (name: string) => pairs.some(([k]) => k === name),
    get: (name: string) => pairs.find(([k]) => k === name)?.[1] ?? null,
    getAll: (name: string) =>
      pairs.filter(([k]) => k === name).map(([, v]) => v),
  } satisfies QueryLike;
}

/** A parameter the link held that the Lab could not use. */
export type Rejected = { param: string; label: string; value: string };

export type DecodedScenario = {
  inputs: Inputs;
  shocks: number[];
  /** True when the link held any scenario parameter. */
  shared: boolean;
  rejected: Rejected[];
  /** What was cut to the Lab's limits, in words. */
  clamped: string[];
};

/** Longest parameter value read; longer ones cannot be valid inputs. */
const MAX_LENGTH = 48;

/** Read a scenario link; anything it cannot use falls back to the example. */
export function decodeScenario(p: QueryLike): DecodedScenario {
  const shared = scenarioParams().some((k) => p.has(k));
  const base: DecodedScenario = {
    inputs: {
      ...DEFAULT_INPUTS,
      protectors: DEFAULT_INPUTS.protectors.map((x) => ({ ...x })),
    },
    shocks: [],
    shared,
    rejected: [],
    clamped: [],
  };
  if (!shared) return base;
  const { rejected, clamped } = base;
  const reject = (param: string, label: string, value: string) =>
    rejected.push({ param, label, value: value.slice(0, 24) });
  const read = (name: string) => {
    const v = p.get(name);
    if (v === null) return null;
    const t = v.trim();
    if (t.length > MAX_LENGTH) {
      return { ok: false as const, raw: t };
    }
    return { ok: true as const, raw: t };
  };

  // Scalars, as typed.
  const inputs = base.inputs;
  for (const [k, name] of Object.entries(SCALAR_PARAMS) as [Scalar, string][]) {
    const v = read(name);
    if (!v) continue;
    if (!v.ok) reject(name, LABEL[k], v.raw);
    else inputs[k] = v.raw;
  }

  // Protector count, clamped to the Lab's 0 to 3.
  let count = DEFAULT_INPUTS.protectors.length;
  const c = read(PROTECTORS_PARAM);
  if (c) {
    if (c.ok && /^\d{1,3}$/.test(c.raw)) {
      count = Number(c.raw);
      if (count > MAX_PROTECTORS) {
        clamped.push(`${count} protectors cut to the Lab's ${MAX_PROTECTORS}`);
        count = MAX_PROTECTORS;
      }
    } else reject(PROTECTORS_PARAM, "Number of protectors", c.raw);
  }
  const fallback = (n: number): ProtectorInput => ({
    ...(DEFAULT_INPUTS.protectors[n] ?? NEW_PROTECTOR),
  });
  inputs.protectors = Array.from({ length: count }, (_, n) => {
    const x = fallback(n);
    for (const f of PROTECTOR_FIELDS) {
      const name = protectorParam(f, n);
      const v = read(name);
      if (!v) continue;
      if (!v.ok)
        reject(name, `Protector ${n + 1} ${PROTECTOR_LABEL[f]}`, v.raw);
      else x[f] = v.raw;
    }
    return x;
  });

  // The Lab's own checks; a field that fails takes the example's value.
  // Reverting the decimals can invalidate an amount, so check again.
  for (let pass = 0; pass < 4; pass++) {
    const errors = toLabInput(inputs).errors;
    if (!errors) break;
    for (const field of Object.keys(errors)) {
      const m = /^(reserve|premium|costs)-(\d)$/.exec(field);
      if (m) {
        const f = m[1] as ProtectorField;
        const n = Number(m[2]);
        const name = protectorParam(f, n);
        const slot = inputs.protectors[n];
        if (!slot) continue;
        reject(name, `Protector ${n + 1} ${PROTECTOR_LABEL[f]}`, slot[f]);
        slot[f] = fallback(n)[f];
      } else if (field in SCALAR_PARAMS) {
        const k = field as Scalar;
        reject(SCALAR_PARAMS[k], LABEL[k], inputs[k]);
        inputs[k] = DEFAULT_INPUTS[k];
      }
    }
  }

  // Shocks, by the stress test's rule; the last two are kept.
  let shocks: number[] = [];
  let valid = 0;
  for (const raw of p.getAll(SHOCK_PARAM)) {
    const v = raw.length > MAX_LENGTH ? null : parseShock(raw);
    if (v === null) reject(SHOCK_PARAM, "Price shock", raw.trim());
    else {
      valid += 1;
      shocks = addShock(shocks, v);
    }
  }
  if (valid > MAX_SHOCKS)
    clamped.push(`only the last ${MAX_SHOCKS} price shocks are kept`);
  base.shocks = shocks;
  // A value both read and rejected is reported once.
  const seen = new Set<string>();
  base.rejected = rejected.filter((r) => {
    const key = `${r.param}=${r.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return base;
}

/** The note shown when a link held values the Lab could not use. */
export function decodeNote(d: DecodedScenario): string | null {
  const parts: string[] = [];
  if (d.rejected.length)
    parts.push(
      `This link held values the Lab cannot use, so the example's are shown instead: ${d.rejected
        .map((r) => `${r.label} ("${r.value}")`)
        .join(", ")}.`,
    );
  if (d.clamped.length)
    parts.push(`Kept within the Lab's limits: ${d.clamped.join("; ")}.`);
  return parts.length ? parts.join(" ") : null;
}
