import assert from "node:assert/strict";
import { test } from "node:test";
import {
  badgeDataUrl,
  badgeOf,
  badgeSnippets,
  badgeSvg,
  badgeUrl,
  escapeXml,
} from "../dist/features/credit/badge.js";
import {
  INVITE_KEY,
  INVITE_MESSAGE,
  INVITE_TTL_MS,
  inviteCode,
  inviteLink,
  isInviteCode,
  readInvite,
  recallInvite,
  rememberInvite,
} from "../dist/features/credit/invite.js";

const ADDR = `addr_test1${"qpzry9x8gf2tvdw0s3jn54khce6mua7l".repeat(4).slice(0, 98)}`;
const B = `${ADDR.slice(0, -1)}x`;

test("an invite code is short, stable and differs between addresses", () => {
  const c = inviteCode(ADDR);
  assert.match(c, /^[0-9a-hjkmnp-tv-z]{8}$/);
  assert.equal(inviteCode(ADDR), c);
  assert.equal(inviteCode(` ${ADDR} `), c);
  assert.notEqual(inviteCode(B), c);
  assert.ok(isInviteCode(c));
  assert.ok(!isInviteCode("ABCDEFGH"));
  assert.ok(!isInviteCode("abcdefgi"));
  assert.ok(!isInviteCode("abc"));
  // Golden value: the derivation must not drift (links already shared).
  assert.equal(inviteCode(ADDR), "46t58fqr");
});

test("the invite link is the home page with the code, and the address only on request", () => {
  const c = inviteCode(ADDR);
  assert.equal(
    inviteLink("https://s.example", ADDR),
    `https://s.example/?invite=${c}`,
  );
  const withRecord = new URL(inviteLink("https://s.example", ADDR, true));
  assert.equal(withRecord.pathname, "/");
  assert.equal(withRecord.searchParams.get("invite"), c);
  assert.equal(withRecord.searchParams.get("from"), ADDR);
  assert.doesNotMatch(INVITE_MESSAGE, /reward|earn|bonus|payout|referral/i);
});

test("reading an invite checks the code and keeps the address only when it matches", () => {
  const c = inviteCode(ADDR);
  assert.deepEqual(readInvite(`?invite=${c}`), { code: c, from: null });
  assert.deepEqual(readInvite(`?invite=${c.toUpperCase()}`), {
    code: c,
    from: null,
  });
  assert.deepEqual(readInvite(`?invite=${c}&from=${ADDR}`), {
    code: c,
    from: ADDR,
  });
  // Someone else's address with this code is ignored.
  assert.deepEqual(readInvite(`?invite=${inviteCode(B)}&from=${ADDR}`), {
    code: inviteCode(B),
    from: null,
  });
  assert.equal(readInvite("?invite=<script>"), null);
  assert.equal(readInvite(""), null);
  assert.equal(readInvite("?from=x"), null);
});

test("the code is remembered for a day, never the address", () => {
  const data = new Map();
  const store = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  const c = inviteCode(ADDR);
  rememberInvite(store, c, 1000);
  assert.doesNotMatch(data.get(INVITE_KEY), /addr_test/);
  assert.equal(recallInvite(store, 1000 + INVITE_TTL_MS - 1), c);
  assert.equal(recallInvite(store, 1000 + INVITE_TTL_MS), null);
  assert.equal(data.has(INVITE_KEY), false);
  rememberInvite(store, "not a code", 1);
  assert.equal(data.has(INVITE_KEY), false);
  data.set(INVITE_KEY, "{broken");
  assert.equal(recallInvite(store, 1), null);
});

test("the badge reads the grade and the closed loans repaid, or a neutral no record", () => {
  assert.deepEqual(badgeOf({ repaid: 8, defaulted: 0 }), {
    label: "CushionLend",
    message: "Grade A+ · 8/8 repaid",
    color: "#1f7a3d",
    grade: "A+",
  });
  assert.equal(
    badgeOf({ repaid: 3, defaulted: 1 }).message,
    "Grade C · 3/4 repaid",
  );
  assert.equal(badgeOf({ repaid: 0, defaulted: 2 }).grade, "F");
  const none = badgeOf({ repaid: 0, defaulted: 0 });
  assert.equal(none.message, "No record");
  assert.equal(none.grade, null);
});

test("every text in the badge SVG is escaped", () => {
  assert.equal(
    escapeXml(`<a href="x">&'</a>`),
    "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
  );
  const svg = badgeSvg({
    label: `<script>alert("x")</script>`,
    message: "a & b",
    color: `red" onload="x`,
    grade: null,
  });
  assert.doesNotMatch(svg, /<script/);
  assert.doesNotMatch(svg, /onload/);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /a &amp; b/);
  assert.match(svg, /fill="#6b5a60"/);
  const ok = badgeSvg(badgeOf({ repaid: 8, defaulted: 0 }));
  assert.match(
    ok,
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="20"/,
  );
  assert.match(ok, />Grade A\+ · 8\/8 repaid</);
  assert.match(
    badgeDataUrl(badgeOf({ repaid: 1, defaulted: 0 })),
    /^data:image\/svg\+xml;charset=utf-8,%3Csvg/,
  );
});

test("the badge URL and snippets link to the passport page", () => {
  const url = badgeUrl("https://s.example", ADDR);
  assert.equal(url, `https://s.example/api/v1/credit/${ADDR}/badge.svg`);
  const s = badgeSnippets("https://s.example", ADDR);
  assert.equal(
    s.html,
    `<a href="https://s.example/app/credit/${ADDR}"><img src="${url}" alt="CushionLend Shield credit passport" height="20"></a>`,
  );
  assert.equal(
    s.markdown,
    `[![CushionLend Shield credit passport](${url})](https://s.example/app/credit/${ADDR})`,
  );
});
