// Prints a new VAPID key pair for phone push (Web Push) as the two .env
// lines the server reads. It writes no file: copy the lines into your local
// .env yourself, and never commit them.
// Usage: npm run push-keys -w server   (or: node scripts/push-keys.mjs)
import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
// The browser takes the public key as the uncompressed point 04 ‖ x ‖ y.
const point = Buffer.concat([
  Buffer.of(4),
  Buffer.from(pub.x, "base64url"),
  Buffer.from(pub.y, "base64url"),
]);
console.log(`PUSH_VAPID_PUBLIC_KEY=${point.toString("base64url")}`);
console.log(`PUSH_VAPID_PRIVATE_KEY=${priv.d}`);
console.log("# Also set PUSH_SUBJECT to a mailto: or https: contact URL.");
