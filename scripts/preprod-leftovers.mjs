// Lists what the Preprod test wallets still hold open in the Shield index:
// lender offers and protection commitments (expired or not) and active
// agreements by role, with maturity. Read-only; no keys involved.
//
// Usage: node scripts/preprod-leftovers.mjs [out.json]
import { writeFileSync } from "node:fs";
import { MongoClient } from "mongodb";
import { paymentKeyHash } from "../server/dist/api/read.js";

const wallets = {
  lender: "addr_test1vqmrp70xsp7rt8x8cwexkz28ehdh7nxc84ualtmd8g0n7zqjyu57r",
  borrower: "addr_test1vql92mt7hmqal5zvkwcm3dmzm4hny62lkrv7t44q8x3e99sha5cvy",
  protector1: "addr_test1vz57z4rrsevfge077uwfl5e5g83kvq5remxvqn9c7j0gpnq665yqr",
  protector2: "addr_test1vzad34kyppmekhvltzzg39u5e5ecthx73uhyxwtuq8uq7dq35ydep",
  protector3: "addr_test1vzdz042343hhdyujhrae292095669x3tkvsv9fnfq58xyagjwfuxn",
};
const uri =
  process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const client = new MongoClient(uri);
await client.connect();
const db = client.db(process.env.MONGODB_DB ?? "cushionlend_shield_preprod");
const now = Date.now();
const report = { observedAt: new Date(now).toISOString(), wallets: {} };
for (const [name, address] of Object.entries(wallets)) {
  const key = paymentKeyHash(address);
  const offers = await db
    .collection("offers")
    .find({ status: "open", lenderCredential: key })
    .project({ ref: 1, expiryMs: 1, lane: 1 })
    .toArray();
  const commitments = await db
    .collection("protectionOffers")
    .find({ status: "open", protector: key })
    .project({ ref: 1, expiryMs: 1, offerRef: 1, lane: 1 })
    .toArray();
  const loans = await db
    .collection("agreements")
    .find({
      status: "active",
      $or: [{ borrower: key }, { lender: key }, { protectors: key }],
    })
    .toArray();
  report.wallets[name] = {
    address,
    offers: offers.map((o) => ({
      ref: o.ref,
      lane: o.lane,
      expired: Number(o.expiryMs) <= now,
    })),
    commitments: commitments.map((c) => ({
      ref: c.ref,
      lane: c.lane,
      offerRef: c.offerRef,
      expired: Number(c.expiryMs) <= now,
    })),
    loans: loans.map((l) => ({
      loanId: l.loanId,
      currentRef: l.currentRef,
      role:
        l.borrower === key
          ? "borrower"
          : l.lender === key
            ? "lender"
            : "protector",
      maturityMs: String(l.maturityMs ?? l.datumSnapshot?.maturity_ms ?? ""),
      matured: Number(l.maturityMs ?? l.datumSnapshot?.maturity_ms ?? 0) <= now,
    })),
  };
}
const checkpoint = await db.collection("indexerCheckpoints").findOne({});
report.indexHeight = checkpoint?.tipHeight ?? null;
report.indexSlot = checkpoint?.slot ?? null;
await client.close();
const text = `${JSON.stringify(report, null, 2)}\n`;
if (process.argv[2]) writeFileSync(process.argv[2], text);
process.stdout.write(text);
