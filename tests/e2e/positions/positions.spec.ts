/**
 * Secondary-market screens with a mocked API: a listing is signed with
 * CIP-30 signData over the exact canonical statement and moves nothing;
 * withdrawal signs its own delete statement; stale listings are labelled
 * and refused; a shared body that is unreadable or is not the listed sale is
 * refused by the X-Ray before any signature. The real assignment, ledger
 * rejection and witness checks live in real-chain.spec.ts.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildSelfPayment,
  bytesToHex,
  decodeWalletUtxo,
  encodeAddress,
  listingPayload,
  utf8,
  verifyDataSignature,
} from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import {
  accessible,
  connect,
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  NOW_MS,
  ok,
  TIP_SLOT,
  UNIT,
} from "../borrow/mock";

const shots = fileURLToPath(
  new URL("../../../evidence/stages/31/screenshots/", import.meta.url),
);
mkdirSync(shots, { recursive: true });

const ORIGIN = "http://127.0.0.1:4180";
const DEPLOYMENT = "d".repeat(64);
const NONCE = "5".repeat(64);
const LID = "4".repeat(64);
const SELLER = "3".repeat(56);
const BORROWER = "2".repeat(56);
const sellerAddress = encodeAddress(
  Uint8Array.from([0x60, ...Buffer.from(SELLER, "hex")]),
);

function listing(o: Partial<Record<string, unknown>> = {}) {
  return {
    listingId: LID,
    loanId: "ab".repeat(32),
    stateVersion: "1",
    currentRef: `${"9".repeat(64)}#0`,
    role: "lender",
    index: null,
    seller: SELLER,
    sellerAddress,
    asset: UNIT,
    price: "900",
    expiresAtMs: String(NOW_MS + 3_600_000),
    createdAt: new Date(NOW_MS).toISOString(),
    status: "listed",
    validity: "valid",
    verified: true,
    holdsFunds: false,
    ...o,
  };
}

const detail = (loan: ReturnType<typeof loanView>) => ({
  loan,
  transitions: [],
  successor: null,
  freshness: freshness(),
});

const positions = (address: string, key: string, lending: unknown[]) => ({
  address,
  paymentKeyHash: key,
  borrowing: [],
  lending,
  protecting: [],
  openOffers: [],
  openProtection: [],
  freshness: freshness(),
});

/** Mocked listing API that records what the browser sent. */
function listingRoutes(state: {
  listings: ReturnType<typeof listing>[];
  mine?: ReturnType<typeof listing>[];
  posts: { method: string; path: string; body: unknown }[];
}) {
  return (method: string, path: string, body: unknown) => {
    if (path.startsWith("/api/v1/listing"))
      state.posts.push({ method, path, body });
    if (method === "POST" && path === "/api/v1/listing-challenges")
      return {
        body: ok({
          nonce: NONCE,
          action: (body as { action: string }).action,
          listingId: (body as { listingId: string | null }).listingId,
          domain: ORIGIN,
          network: "preprod",
          deploymentId: DEPLOYMENT,
          expiresAt: new Date(NOW_MS + 300_000).toISOString(),
        }),
      };
    if (method === "POST" && path === "/api/v1/listings") {
      const b = body as Record<string, unknown>;
      return {
        status: 201,
        body: ok(listing({ ...b, seller: undefined, sellerAddress: b.seller })),
      };
    }
    if (method === "DELETE" && path.startsWith("/api/v1/listings/"))
      return {
        body: ok({ listingId: path.split("/").pop(), status: "withdrawn" }),
      };
    if (method === "GET" && path.startsWith("/api/v1/listings?"))
      return {
        body: ok({
          items: path.includes("seller=") ? (state.mine ?? []) : state.listings,
        }),
      };
    if (method === "GET" && path.startsWith("/api/v1/listings/"))
      return {
        body: ok(
          state.listings.find((l) => l.listingId === path.split("/").pop()) ??
            listing(),
        ),
      };
    return null;
  };
}

async function openPositions(page: Page) {
  await page.goto("/app/positions");
  await connect(page);
}

test("a listing is a signed statement over the exact terms and moves nothing", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const address = encodeAddress(wallet.addressBytes(0));
  const loan = loanView({ borrower: BORROWER, lender: key });
  const state = { listings: [], posts: [] as never[] } as Parameters<
    typeof listingRoutes
  >[0];
  const requests = await mockApi(page, {
    utxoRefs: refs,
    loans: { [loan.loanId]: detail(loan) },
    positions: positions(address, key, [loan]),
    extra: listingRoutes(state),
  });
  await openPositions(page);
  await expect(page.getByTestId("listings")).toContainText(
    "No positions are listed",
  );
  const row = page.locator(`[data-listable="${loan.loanId}"]`);
  await expect(row).toHaveAttribute("data-role", "lender");
  await row.getByLabel("Price (tUSDM units)").fill("900");
  await row.getByLabel("Listed for").selectOption({ label: "1 day" });
  await accessible(page);
  await row.getByRole("button", { name: "Sign and list" }).click();
  await expect(page.locator('[data-notice="LISTED"]')).toContainText(
    "No funds moved.",
  );

  // The proof covers exactly the statement the page built from the challenge.
  const post = state.posts.find(
    (p) => p.method === "POST" && p.path === "/api/v1/listings",
  )?.body as Record<string, string>;
  expect(post).toMatchObject({
    seller: address,
    loanId: loan.loanId,
    stateVersion: loan.version,
    currentRef: loan.currentRef,
    role: "lender",
    index: null,
    price: "900",
    nonce: NONCE,
  });
  const payload = utf8(
    listingPayload({
      action: "create-listing",
      domain: ORIGIN,
      network: "preprod",
      deploymentId: DEPLOYMENT,
      seller: address,
      nonce: NONCE,
      loanId: loan.loanId,
      stateVersion: loan.version,
      currentRef: loan.currentRef,
      role: "lender",
      index: null,
      price: "900",
      asset: UNIT,
      expiresAt: post.expiresAt as string,
    }),
  );
  expect(
    verifyDataSignature(
      { signature: post.signature as string, key: post.key as string },
      payload,
      address,
    ).keyHash,
  ).toBe(key);
  // One day from ledger time, not the browser clock.
  expect(BigInt(post.expiresAt as string)).toBe(BigInt(NOW_MS) + 86_400_000n);
  // Nothing was built, signed as a transaction or submitted.
  expect(requests.filter((r) => r.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
  expect(wallet.calls).toContain("signData");
  expect(wallet.calls).not.toContain("signTx");
  expect(wallet.calls).not.toContain("submitTx");
  await page.screenshot({
    path: `${shots}listing-created.png`,
    fullPage: true,
  });
});

test("withdrawal signs its own delete statement; stale listings are labelled", async ({
  page,
}) => {
  const { key, refs, wallet } = await fixedWallet(page);
  const address = encodeAddress(wallet.addressBytes(0));
  const mine = [
    listing({ seller: key, sellerAddress: address }),
    listing({
      listingId: "6".repeat(64),
      seller: key,
      sellerAddress: address,
      stateVersion: "0",
      validity: "stale",
    }),
  ];
  const state = { listings: [], mine, posts: [] as never[] } as Parameters<
    typeof listingRoutes
  >[0];
  await mockApi(page, {
    utxoRefs: refs,
    positions: positions(address, key, []),
    extra: listingRoutes(state),
  });
  await openPositions(page);
  const stale = page.locator(`[data-my-listing="${"6".repeat(64)}"]`);
  await expect(stale).toHaveAttribute("data-validity", "stale");
  await expect(stale).toContainText(
    "Stale: the agreement changed since listing",
  );
  await page.screenshot({ path: `${shots}listing-stale.png`, fullPage: true });
  await page
    .locator(`[data-my-listing="${LID}"]`)
    .getByRole("button", { name: "Withdraw" })
    .click();
  await expect(page.locator('[data-notice="WITHDRAWN"]')).toContainText(
    "Nothing on chain changed.",
  );
  const challenge = state.posts.find(
    (p) => p.path === "/api/v1/listing-challenges",
  )?.body;
  expect(challenge).toEqual({
    wallet: address,
    action: "delete-listing",
    listingId: LID,
  });
  const del = state.posts.find((p) => p.method === "DELETE")?.body as Record<
    string,
    string
  >;
  expect(
    verifyDataSignature(
      { signature: del.signature as string, key: del.key as string },
      utf8(
        listingPayload({
          action: "delete-listing",
          domain: ORIGIN,
          network: "preprod",
          deploymentId: DEPLOYMENT,
          seller: address,
          nonce: NONCE,
          listingId: LID,
        }),
      ),
      address,
    ).keyHash,
  ).toBe(key);
});

test("a stale listing cannot start a sale", async ({ page }) => {
  const { refs } = await fixedWallet(page);
  const loan = loanView({ borrower: BORROWER, lender: SELLER, version: 2n });
  const state = {
    listings: [listing({ validity: "stale" })],
    posts: [] as never[],
  } as Parameters<typeof listingRoutes>[0];
  const requests = await mockApi(page, {
    utxoRefs: refs,
    loans: { [loan.loanId]: detail(loan) },
    extra: listingRoutes(state),
  });
  await page.goto(`/app/positions/${LID}`);
  await connect(page);
  await expect(
    page.locator('[data-error-code="LISTING_INVALID"]'),
  ).toContainText("This listing is stale");
  await expect(
    page.getByRole("button", { name: "Build the sale" }),
  ).toBeDisabled();
  expect(requests.filter((r) => r.path.startsWith("/api/v1/build/"))).toEqual(
    [],
  );
  await page.screenshot({ path: `${shots}session-stale.png`, fullPage: true });
});

test("a shared body that is not the listed sale is refused before signing", async ({
  page,
}) => {
  const { refs, wallet } = await fixedWallet(page);
  const me = Buffer.from(wallet.keyHash).toString("hex");
  // The connected wallet is the borrower asked to consent.
  const loan = loanView({ borrower: me, lender: SELLER });
  const state = { listings: [listing()], posts: [] as never[] } as Parameters<
    typeof listingRoutes
  >[0];
  await mockApi(page, {
    utxoRefs: refs,
    loans: { [loan.loanId]: detail(loan) },
    extra: listingRoutes(state),
  });
  const buyer = encodeAddress(
    Uint8Array.from([0x60, ...Buffer.from("7a".repeat(28), "hex")]),
  );
  const packet = (cbor: string, purchase = "900") =>
    Buffer.from(
      JSON.stringify({ v: 1, listingId: LID, buyer, purchase, cbor }),
    ).toString("base64url");

  // A hostile body: a plain payment that spends the borrower's own funds.
  const utxos = (await wallet.call("getUtxos", [])) as string[];
  const hostile = buildSelfPayment({
    utxos: utxos.map(decodeWalletUtxo),
    changeAddressHex: bytesToHex(wallet.addressBytes(0)),
    amount: 2_000_000n,
    tipSlot: TIP_SLOT,
    params: {
      minFeeA: 44n,
      minFeeB: 155381n,
      coinsPerUtxoByte: 4310n,
      maxTxSize: 16384,
    },
  });
  await page.goto(`/app/positions/${LID}#p=${packet(hostile.cbor, "1")}`);
  await connect(page);
  const consent = page.getByTestId("consent");
  await expect(consent).toContainText("Review and sign as the borrower");
  await expect(consent.getByTestId("mismatches")).toContainText("inputs");
  await expect(consent.getByTestId("mismatches")).toContainText("purchase");
  await expect(
    consent.getByRole("button", { name: "Approve and sign in wallet" }),
  ).toBeDisabled();
  await page.screenshot({
    path: `${shots}consent-hostile.png`,
    fullPage: true,
  });

  // Unreadable bytes are refused outright.
  await page.goto(`/app/positions/${LID}#p=${packet("00".repeat(40))}`);
  await expect(
    page.locator('[data-error-code="TX_BODY_MISMATCH"]'),
  ).toContainText("Do not sign it.");
  expect(wallet.calls).not.toContain("signTx");
});
