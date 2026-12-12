/**
 * A small QR code encoder (ISO/IEC 18004): byte mode, error correction
 * level M, versions 1 to 10, with the standard mask selection. Enough for
 * the app's share links; no browser and no clock, so it tests on its own.
 *
 * Coordinates are (x, y): x is the column, y the row; `modules[y][x]` is
 * true for a dark module.
 */

export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 10;
/** The light border the standard asks for around the symbol, in modules. */
export const QUIET_ZONE = 4;

export type QrCode = {
  version: number;
  /** Modules per side: 17 + 4 × version. */
  size: number;
  /** The mask pattern (0 to 7) chosen by the lowest penalty. */
  mask: number;
  modules: boolean[][];
};

/**
 * Error correction level M per version: EC codewords per block, then
 * (blocks, data codewords per block) for each block group.
 */
const BLOCKS_M: readonly [number, ...[number, number][]][] = [
  [10, [1, 16]],
  [16, [1, 28]],
  [26, [1, 44]],
  [18, [2, 32]],
  [24, [2, 43]],
  [16, [4, 27]],
  [18, [4, 31]],
  [22, [2, 38], [2, 39]],
  [22, [3, 36], [2, 37]],
  [26, [4, 43], [1, 44]],
];

/** Centres of the alignment patterns per version (row and column). */
const ALIGNMENT: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

function spec(version: number) {
  const row = BLOCKS_M[version - 1];
  if (!row) throw new RangeError(`Unsupported QR version ${version}.`);
  const [ec, ...groups] = row;
  const blocks = groups.flatMap(([count, data]) =>
    Array.from({ length: count }, () => data),
  );
  return { ec, blocks };
}

/** Data codewords a version holds at level M. */
export function dataCodewords(version: number): number {
  return spec(version).blocks.reduce((a, b) => a + b, 0);
}

/** Bits of the byte-mode character count field. */
const countBits = (version: number) => (version < 10 ? 8 : 16);

/** The most bytes a version holds in byte mode at level M. */
export function byteCapacity(version: number): number {
  return Math.floor((dataCodewords(version) * 8 - 4 - countBits(version)) / 8);
}

/** UTF-8 bytes of a string (lone surrogates become U+FFFD). */
export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    let c = ch.codePointAt(0) ?? 0xfffd;
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000)
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63),
        0x80 | (c & 63),
      );
  }
  return out;
}

/* ------------------------------------------------------- Reed-Solomon */

/** Multiplication in GF(2^8) with the QR polynomial x^8+x^4+x^3+x^2+1. */
export function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** The generator polynomial of a degree, highest term dropped. */
export function rsDivisor(degree: number): number[] {
  const result = Array.from({ length: degree }, () => 0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j] as number, root);
      if (j + 1 < degree)
        result[j] = (result[j] as number) ^ (result[j + 1] as number);
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

/** The error correction codewords of a block of data codewords. */
export function rsRemainder(data: readonly number[], degree: number): number[] {
  const divisor = rsDivisor(degree);
  const result = Array.from({ length: degree }, () => 0);
  for (const b of data) {
    const factor = b ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] = (result[i] as number) ^ gfMultiply(coef, factor);
    });
  }
  return result;
}

/* ------------------------------------------------- format and version */

/** The 15 format bits for level M and a mask, BCH-coded and masked. */
export function formatBits(mask: number): number {
  const data = mask; // Level M's two bits are 00, ahead of the mask.
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** The 18 version bits (versions 7 and up), BCH-coded. */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0;

/* ------------------------------------------------------------ codewords */

/** The final codeword sequence: data and EC blocks, interleaved. */
export function codewords(bytes: readonly number[], version: number): number[] {
  const capacity = dataCodewords(version);
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  if (bits.length > capacity * 8)
    throw new RangeError("The text does not fit this version.");
  put(0, Math.min(4, capacity * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11)
    data.push(pad);

  const { ec, blocks } = spec(version);
  const split: number[][] = [];
  let at = 0;
  for (const length of blocks) {
    split.push(data.slice(at, at + length));
    at += length;
  }
  const out: number[] = [];
  const longest = Math.max(...blocks);
  for (let i = 0; i < longest; i++)
    for (const block of split)
      if (i < block.length) out.push(block[i] as number);
  const checks = split.map((block) => rsRemainder(block, ec));
  for (let i = 0; i < ec; i++)
    for (const check of checks) out.push(check[i] as number);
  return out;
}

/* --------------------------------------------------------------- matrix */

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] };

function grid(size: number): Grid {
  const row = () => Array.from({ length: size }, () => false);
  return {
    size,
    dark: Array.from({ length: size }, row),
    fixed: Array.from({ length: size }, row),
  };
}

function setFixed(g: Grid, x: number, y: number, dark: boolean) {
  (g.dark[y] as boolean[])[x] = dark;
  (g.fixed[y] as boolean[])[x] = true;
}

function drawFormat(g: Grid, mask: number) {
  const bits = formatBits(mask);
  const s = g.size;
  for (let i = 0; i <= 5; i++) setFixed(g, 8, i, bit(bits, i));
  setFixed(g, 8, 7, bit(bits, 6));
  setFixed(g, 8, 8, bit(bits, 7));
  setFixed(g, 7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i++) setFixed(g, 14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i++) setFixed(g, s - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i++) setFixed(g, 8, s - 15 + i, bit(bits, i));
  setFixed(g, 8, s - 8, true); // The dark module.
}

function drawFunctionPatterns(g: Grid, version: number) {
  const s = g.size;
  for (let i = 0; i < s; i++) {
    setFixed(g, 6, i, i % 2 === 0);
    setFixed(g, i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [s - 4, 3],
    [3, s - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= s || y >= s) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setFixed(g, x, y, d !== 2 && d !== 4);
      }
  }
  const centres = ALIGNMENT[version - 1] ?? [];
  const last = centres.length - 1;
  centres.forEach((cx, i) => {
    centres.forEach((cy, j) => {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === last) ||
        (i === last && j === 0)
      )
        return;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          setFixed(
            g,
            cx + dx,
            cy + dy,
            Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
          );
    });
  });
  drawFormat(g, 0); // Reserves the format areas; redrawn per mask.
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const a = s - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFixed(g, a, b, bit(bits, i));
      setFixed(g, b, a, bit(bits, i));
    }
  }
}

function placeCodewords(g: Grid, data: readonly number[]) {
  const s = g.size;
  let i = 0;
  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let v = 0; v < s; v++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? s - 1 - v : v;
        if ((g.fixed[y] as boolean[])[x] || i >= data.length * 8) continue;
        (g.dark[y] as boolean[])[x] = bit(data[i >>> 3] as number, 7 - (i & 7));
        i++;
      }
  }
}

/** Whether a mask pattern inverts the module at column x, row y. */
export function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      throw new RangeError(`Unknown mask ${mask}.`);
  }
}

function applyMask(g: Grid, mask: number) {
  for (let y = 0; y < g.size; y++)
    for (let x = 0; x < g.size; x++)
      if (!(g.fixed[y] as boolean[])[x] && maskBit(mask, x, y)) {
        const row = g.dark[y] as boolean[];
        row[x] = !row[x];
      }
}

const FINDER_LIKE = [
  [true, false, true, true, true, false, true, false, false, false, false],
  [false, false, false, false, true, false, true, true, true, false, true],
];

/** The standard's penalty score (rules N1 to N4) of a finished matrix. */
export function penalty(modules: readonly (readonly boolean[])[]): number {
  const s = modules.length;
  const at = (x: number, y: number) =>
    (modules[y] as readonly boolean[])[x] as boolean;
  let score = 0;
  for (const horizontal of [true, false]) {
    for (let a = 0; a < s; a++) {
      let run = 1;
      for (let b = 1; b <= s; b++) {
        const same =
          b < s &&
          (horizontal ? at(b, a) === at(b - 1, a) : at(a, b) === at(a, b - 1));
        if (same) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      for (let b = 0; b + 11 <= s; b++)
        for (const pattern of FINDER_LIKE)
          if (
            pattern.every((p, k) =>
              horizontal ? at(b + k, a) === p : at(a, b + k) === p,
            )
          )
            score += 40;
    }
  }
  for (let y = 0; y + 1 < s; y++)
    for (let x = 0; x + 1 < s; x++) {
      const c = at(x, y);
      if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1))
        score += 3;
    }
  let dark = 0;
  for (const row of modules) for (const m of row) if (m) dark++;
  const total = s * s;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
}

/** The smallest version (1 to 10) that holds this many bytes, or null. */
export function versionFor(byteLength: number): number | null {
  for (let v = QR_MIN_VERSION; v <= QR_MAX_VERSION; v++)
    if (byteLength <= byteCapacity(v)) return v;
  return null;
}

/**
 * Encode text as a QR code. `mask` forces a pattern (for tests); otherwise
 * the pattern with the lowest penalty is used. Throws a RangeError when the
 * text needs more than version 10 holds (213 bytes).
 */
export function encodeQr(
  text: string,
  options: { minVersion?: number; mask?: number } = {},
): QrCode {
  const bytes = utf8Bytes(text);
  const fits = versionFor(bytes.length);
  if (fits === null)
    throw new RangeError(
      `The text is ${bytes.length} bytes; a QR code here holds at most ${byteCapacity(QR_MAX_VERSION)}.`,
    );
  const version = Math.max(fits, options.minVersion ?? QR_MIN_VERSION);
  if (version > QR_MAX_VERSION) throw new RangeError("Unsupported QR version.");
  const size = 17 + 4 * version;
  const base = grid(size);
  drawFunctionPatterns(base, version);
  placeCodewords(base, codewords(bytes, version));

  const masks =
    options.mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [options.mask];
  let best: { mask: number; modules: boolean[][]; score: number } | null = null;
  for (const mask of masks) {
    const g: Grid = {
      size,
      dark: base.dark.map((r) => [...r]),
      fixed: base.fixed,
    };
    applyMask(g, mask);
    drawFormat(g, mask);
    const score = penalty(g.dark);
    if (!best || score < best.score) best = { mask, modules: g.dark, score };
  }
  const chosen = best as { mask: number; modules: boolean[][] };
  return { version, size, mask: chosen.mask, modules: chosen.modules };
}

/* ---------------------------------------------------------------- SVG */

const XML: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
/** Text made safe for XML content and attribute values. */
export const xmlEscape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => XML[c] as string);

/**
 * The dark modules as one SVG path, offset by the quiet zone: each
 * horizontal run of dark modules is one rectangle.
 */
export function qrPath(code: QrCode, quiet = QUIET_ZONE): string {
  const parts: string[] = [];
  code.modules.forEach((row, y) => {
    let x = 0;
    while (x < code.size) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < code.size && row[end]) end++;
      parts.push(`M${x + quiet} ${y + quiet}h${end - x}v1h-${end - x}z`);
      x = end;
    }
  });
  return parts.join("");
}

/**
 * A standalone SVG file of the code: a white square with the quiet zone,
 * dark modules on it, and the encoded text as its title.
 */
export function qrSvg(
  code: QrCode,
  options: { title?: string; scale?: number; quiet?: number } = {},
): string {
  const quiet = options.quiet ?? QUIET_ZONE;
  const side = code.size + 2 * quiet;
  const px = side * (options.scale ?? 8);
  const title = options.title
    ? `<title>${xmlEscape(options.title)}</title>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges">${title}<rect width="${side}" height="${side}" fill="#ffffff"/><path fill="#000000" d="${qrPath(code, quiet)}"/></svg>`;
}
