// Origin proxy on the host PC (127.0.0.1 only), between the tunnel and the
// API. It refuses any request without the shared secret, so the tunnel's
// public address cannot be used to reach the API directly, and it names the
// visitor in X-Forwarded-For from the Pages Function's x-shield-client
// header. The API trusts that header from loopback only (TRUST_PROXY=loopback).
//
//   ORIGIN_SECRET=<secret> node origin-proxy.mjs [listenPort] [apiPort]
import { timingSafeEqual } from "node:crypto";
import { createServer, request as forward } from "node:http";
import { isIP } from "node:net";

const secret = Buffer.from(process.env.ORIGIN_SECRET ?? "");
if (secret.length < 32)
  throw new Error("ORIGIN_SECRET must be at least 32 characters.");
const listen = Number(process.argv[2] ?? 8787);
const api = Number(process.argv[3] ?? 4000);

const allowed = (value) => {
  const given = Buffer.from(String(value ?? ""));
  return given.length === secret.length && timingSafeEqual(given, secret);
};

createServer((req, res) => {
  if (!allowed(req.headers["x-shield-origin"])) {
    res.writeHead(403, { "content-type": "text/plain" }).end("forbidden");
    return;
  }
  const client = String(req.headers["x-shield-client"] ?? "");
  const headers = { ...req.headers };
  for (const name of Object.keys(headers))
    if (
      name.startsWith("x-shield-") ||
      name.startsWith("cf-") ||
      name === "x-forwarded-for"
    )
      delete headers[name];
  if (isIP(client)) headers["x-forwarded-for"] = client;
  const out = forward(
    {
      host: "127.0.0.1",
      port: api,
      method: req.method,
      path: req.url,
      headers,
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  out.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("the API is not running");
  });
  req.pipe(out);
}).listen(listen, "127.0.0.1", () =>
  console.log(`origin proxy on 127.0.0.1:${listen} -> API :${api}`),
);
