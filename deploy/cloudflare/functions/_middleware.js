// Cloudflare Pages Function: the site's /api and /health requests go to the
// API on the host PC, through its tunnel (ORIGIN_URL). Everything else is the
// static client and never reaches this function (see _routes.json).
//
// The PC's origin proxy accepts only requests carrying ORIGIN_SECRET, and
// takes the visitor's address from x-shield-client, which only this function
// sets (from Cloudflare's CF-Connecting-IP).
const API = /^\/(?:api\/|health(?:\/|$))/;

const unavailable = (message) =>
  new Response(
    JSON.stringify({
      ok: false,
      error: { code: "PROVIDER_UNAVAILABLE", message, retryable: true },
    }),
    {
      status: 503,
      headers: { "content-type": "application/json", "retry-after": "30" },
    },
  );

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  if (!API.test(url.pathname)) return next();
  // Quick tunnels cannot stream server-sent events; the app then refreshes
  // its data on a timer instead.
  if (url.pathname === "/api/v1/events")
    return new Response(null, { status: 204 });
  const secret = String(env.ORIGIN_SECRET ?? "").trim();
  if (!env.ORIGIN_URL || !secret)
    return unavailable("The demo server is not connected.");
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()])
    if (name.startsWith("cf-") || name === "x-forwarded-for") headers.delete(name);
  headers.set("x-shield-origin", secret);
  headers.set("x-shield-client", request.headers.get("cf-connecting-ip") ?? "");
  const method = request.method;
  try {
    const answer = await fetch(new URL(url.pathname + url.search, env.ORIGIN_URL), {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    });
    return new Response(answer.body, answer);
  } catch {
    return unavailable("The demo server is offline right now.");
  }
}
