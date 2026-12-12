import assert from "node:assert/strict";
import { test } from "node:test";
import {
  byteCapacity,
  codewords,
  dataCodewords,
  encodeQr,
  formatBits,
  gfMultiply,
  maskBit,
  penalty,
  QR_MAX_VERSION,
  qrPath,
  qrSvg,
  rsRemainder,
  utf8Bytes,
  versionBits,
  versionFor,
  xmlEscape,
} from "../dist/features/share/qr.js";

test("GF(256) multiplication uses the QR polynomial 0x11d", () => {
  assert.equal(gfMultiply(3, 7), 9);
  assert.equal(gfMultiply(2, 128), 0x1d);
  assert.equal(gfMultiply(0, 200), 0);
  assert.equal(gfMultiply(1, 200), 200);
  for (let x = 1; x < 256; x += 17)
    for (let y = 1; y < 256; y += 13)
      assert.equal(gfMultiply(x, y), gfMultiply(y, x));
});

test("Reed-Solomon codewords match the published examples", () => {
  // ISO/IEC 18004 Annex I: "01234567", version 1-M.
  assert.deepEqual(
    rsRemainder(
      [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17],
      10,
    ),
    [165, 36, 212, 193, 237, 54, 199, 135, 44, 85],
  );
  // The widely used "HELLO WORLD" 1-M walk-through.
  assert.deepEqual(
    rsRemainder(
      [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17],
      10,
    ),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23],
  );
});

test("format bits for level M match the standard's table", () => {
  const table = [
    "101010000010010",
    "101000100100101",
    "101111001111100",
    "101101101001011",
    "100010111111001",
    "100000011001110",
    "100111110010111",
    "100101010100000",
  ];
  for (const [mask, bits] of table.entries())
    assert.equal(formatBits(mask).toString(2).padStart(15, "0"), bits);
});

test("version bits match the standard's table", () => {
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(8), 0x085bc);
  assert.equal(versionBits(9), 0x09a99);
  assert.equal(versionBits(10), 0x0a4d3);
});

test("byte-mode capacity at level M, versions 1 to 10", () => {
  assert.deepEqual(
    Array.from({ length: 10 }, (_, i) => byteCapacity(i + 1)),
    [14, 26, 42, 62, 84, 106, 122, 152, 180, 213],
  );
  assert.deepEqual(
    Array.from({ length: 10 }, (_, i) => dataCodewords(i + 1)),
    [16, 28, 44, 64, 86, 108, 124, 154, 182, 216],
  );
  assert.equal(versionFor(14), 1);
  assert.equal(versionFor(15), 2);
  assert.equal(versionFor(213), 10);
  assert.equal(versionFor(214), null);
  assert.equal(QR_MAX_VERSION, 10);
});

test("UTF-8 bytes, including astral characters", () => {
  assert.deepEqual(utf8Bytes("A"), [0x41]);
  assert.deepEqual(utf8Bytes("é"), [0xc3, 0xa9]);
  assert.deepEqual(utf8Bytes("✓"), [0xe2, 0x9c, 0x93]);
  assert.deepEqual(utf8Bytes("🛡"), [0xf0, 0x9f, 0x9b, 0xa1]);
});

test("data codewords: mode, count, bytes, terminator and pad bytes", () => {
  const words = codewords(utf8Bytes("Hi"), 1);
  // 0100 | 00000010 | 01001000 01101001 | 0000, then 0xEC 0x11 ...
  assert.deepEqual(words.slice(0, 4), [0x40, 0x24, 0x86, 0x90]);
  assert.deepEqual(words.slice(4, 8), [0xec, 0x11, 0xec, 0x11]);
  assert.equal(words.length, 26);
  assert.deepEqual(words.slice(16), rsRemainder(words.slice(0, 16), 10));
  // Version 10 has a 16-bit count and five interleaved blocks.
  assert.equal(codewords(utf8Bytes("x".repeat(213)), 10).length, 346);
});

/** The rows of "https://cushionlend.app", read back by an independent decoder. */
const KNOWN = [
  "#######...#..#..#.#######",
  "#.....#...##.####.#.....#",
  "#.###.#.###.#..##.#.###.#",
  "#.###.#.##.#.###..#.###.#",
  "#.###.#.##..#...#.#.###.#",
  "#.....#.#...#.##..#.....#",
  "#######.#.#.#.#.#.#######",
  "........#.#.#..##........",
  "#.#####...#..#....#####..",
  "##.....###.###..##.#...#.",
  "#.....###.##.###.#####.##",
  ".......#...#....###.....#",
  "..#####..#..###..##.#.###",
  "#...#....#......##.#.#.#.",
  "#.#...#.#####..##.####.##",
  "#.####..##.#..#.##.##...#",
  "#..####..###.##.#####.#..",
  "........#...#.###...##...",
  "#######..#......#.#.#.###",
  "#.....#.##..#...#...##.#.",
  "#.###.#.#...#########.###",
  "#.###.#.###...#..##.#####",
  "#.###.#.#..##..##....##.#",
  "#.....#..###...##..###..#",
  "#######.#####.....#######",
];

const rowsOf = (q) =>
  q.modules.map((r) => r.map((b) => (b ? "#" : ".")).join(""));

test("a known code: version 2-M, mask 2", () => {
  const q = encodeQr("https://cushionlend.app");
  assert.equal(q.version, 2);
  assert.equal(q.size, 25);
  assert.equal(q.mask, 2);
  assert.deepEqual(rowsOf(q), KNOWN);
});

/* An independent reader: function areas, zigzag order, unmasking, block
 * de-interleaving and the byte-mode header, written apart from the encoder. */
const ALIGN = [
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
const GROUPS = [
  [10, [16]],
  [16, [28]],
  [26, [44]],
  [18, [32, 32]],
  [24, [43, 43]],
  [16, [27, 27, 27, 27]],
  [18, [31, 31, 31, 31]],
  [22, [38, 38, 39, 39]],
  [22, [36, 36, 36, 37, 37]],
  [26, [43, 43, 43, 43, 44]],
];

function reserved(version) {
  const n = 17 + 4 * version;
  const r = Array.from({ length: n }, () => Array(n).fill(false));
  const box = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++)
        if (x >= 0 && y >= 0 && x < n && y < n) r[y][x] = true;
  };
  box(0, 0, 9, 9);
  box(n - 8, 0, 8, 9);
  box(0, n - 8, 9, 8);
  box(6, 0, 1, n);
  box(0, 6, n, 1);
  // Alignment patterns everywhere on the grid except over the finders.
  const c = ALIGN[version - 1];
  for (const x of c)
    for (const y of c) {
      const nearFinder =
        (x < 9 && y < 9) || (x > n - 9 && y < 9) || (x < 9 && y > n - 9);
      if (!nearFinder) box(x - 2, y - 2, 5, 5);
    }
  if (version >= 7) {
    box(n - 11, 0, 3, 6);
    box(0, n - 11, 6, 3);
  }
  return r;
}

function readFormat(m) {
  let bits = 0;
  const n = m.length;
  const first = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  first.forEach(([x, y], i) => {
    if (m[y][x]) bits |= 1 << i;
  });
  let second = 0;
  for (let i = 0; i < 8; i++) if (m[8][n - 1 - i]) second |= 1 << i;
  for (let i = 8; i < 15; i++) if (m[n - 15 + i][8]) second |= 1 << i;
  return [bits, second];
}

function decode(q) {
  const m = q.modules;
  const n = m.length;
  const version = (n - 17) / 4;
  const [a, b] = readFormat(m);
  assert.equal(a, b, "both format copies agree");
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => formatBits(k) === a);
  assert.notEqual(mask, undefined, "format bits name a level-M mask");
  assert.equal(m[n - 8][8], true, "the dark module");
  const r = reserved(version);
  const bits = [];
  let upward = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) {
      const y = upward ? n - 1 - i : i;
      for (const x of [right, right - 1])
        if (!r[y][x]) bits.push(m[y][x] !== maskBit(mask, x, y) ? 1 : 0);
    }
    upward = !upward;
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(bits.slice(i, i + 8).reduce((x, y) => (x << 1) | y, 0));
  const [ec, lengths] = GROUPS[version - 1];
  const blocks = lengths.map(() => []);
  let at = 0;
  for (let i = 0; i < Math.max(...lengths); i++)
    lengths.forEach((len, k) => {
      if (i < len) blocks[k].push(bytes[at++]);
    });
  const checks = lengths.map(() => []);
  for (let i = 0; i < ec; i++)
    for (const check of checks) check.push(bytes[at++]);
  for (const [k, block] of blocks.entries())
    assert.deepEqual(checks[k], rsRemainder(block, ec), "EC codewords hold");
  const data = blocks.flat();
  const stream = data.flatMap((x) =>
    Array.from({ length: 8 }, (_, i) => (x >> (7 - i)) & 1),
  );
  const take = (count) => {
    const v = stream.splice(0, count).reduce((x, y) => (x << 1) | y, 0);
    return v;
  };
  assert.equal(take(4), 0b0100, "byte mode");
  const length = take(version < 10 ? 8 : 16);
  const out = Array.from({ length }, () => take(8));
  return { mask, text: new TextDecoder().decode(Uint8Array.from(out)) };
}

test("every version and mask reads back to the same text", () => {
  for (let v = 1; v <= 10; v++) {
    const cap = byteCapacity(v);
    for (const text of [
      "y".repeat(cap),
      Array.from({ length: cap }, (_, i) =>
        String.fromCharCode(33 + ((i * 7) % 90)),
      ).join(""),
    ]) {
      const q = encodeQr(text);
      assert.equal(q.version, v);
      assert.equal(q.size, 17 + 4 * v);
      assert.equal(decode(q).text, text);
    }
  }
  const url = `https://example.com/check?tx=${"ab".repeat(32)}`;
  for (let mask = 0; mask < 8; mask++) {
    const q = encodeQr(url, { mask });
    assert.equal(q.mask, mask);
    assert.deepEqual(decode(q), { mask, text: url });
  }
  assert.equal(decode(encodeQr("Ünïcödé ✓ 🛡")).text, "Ünïcödé ✓ 🛡");
});

test("finder, timing and version patterns are where the standard puts them", () => {
  const q = encodeQr("v".repeat(150)); // Version 8: has version blocks.
  assert.equal(q.version, 8);
  const m = q.modules;
  const n = q.size;
  const finder = [
    "#######",
    "#.....#",
    "#.###.#",
    "#.###.#",
    "#.###.#",
    "#.....#",
    "#######",
  ];
  for (const [x0, y0] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ])
    for (const [dy, line] of finder.entries())
      assert.equal(
        m[y0 + dy]
          .slice(x0, x0 + 7)
          .map((b) => (b ? "#" : "."))
          .join(""),
        line,
      );
  for (let i = 8; i < n - 8; i++) {
    assert.equal(m[6][i], i % 2 === 0);
    assert.equal(m[i][6], i % 2 === 0);
  }
  let top = 0;
  let left = 0;
  for (let i = 0; i < 18; i++) {
    const a = n - 11 + (i % 3);
    const b = Math.floor(i / 3);
    if (m[b][a]) top |= 1 << i;
    if (m[a][b]) left |= 1 << i;
  }
  assert.equal(top, versionBits(8));
  assert.equal(left, versionBits(8));
});

test("the chosen mask has the lowest penalty", () => {
  const text = "https://cushionlend.app/app/credit/addr_test1example";
  const chosen = encodeQr(text);
  for (let mask = 0; mask < 8; mask++)
    assert.ok(
      penalty(chosen.modules) <= penalty(encodeQr(text, { mask }).modules),
    );
});

test("too long for version 10 is refused", () => {
  assert.throws(() => encodeQr("z".repeat(214)), RangeError);
  assert.throws(() => encodeQr("é".repeat(107)), /214 bytes/);
});

test("SVG: quiet zone, escaped title, one rectangle per dark run", () => {
  const q = encodeQr("https://cushionlend.app");
  const path = qrPath(q);
  // The first row starts with a run of seven dark modules at (4, 4).
  assert.ok(path.startsWith("M4 4h7v1h-7z"));
  const svg = qrSvg(q, { title: 'Link <a href="x">&' });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 33 33"/);
  assert.match(svg, /<rect width="33" height="33" fill="#ffffff"\/>/);
  assert.match(svg, /<title>Link &lt;a href=&quot;x&quot;&gt;&amp;<\/title>/);
  assert.equal(svg.includes("<a "), false);
  assert.equal(xmlEscape(`'"<>&`), "&apos;&quot;&lt;&gt;&amp;");
  // Every dark module is covered by exactly the runs in the path.
  let dark = 0;
  for (const row of q.modules) for (const b of row) if (b) dark++;
  const covered = [...path.matchAll(/h(\d+)v1/g)].reduce(
    (s, x) => s + Number(x[1]),
    0,
  );
  assert.equal(covered, dark);
});
