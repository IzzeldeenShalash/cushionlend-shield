# Quality: performance, browsers, outages and scans

The figures below were measured on the integrated product against the real
Preprod index and server; rerun the commands to measure again. Nothing here is
a production capacity claim: one host, loopback traffic, testnet data.

## Commands

```sh
just test-bundle       # bundle profile of client/dist (build first)
just test-performance  # API latency, then the OWASP checks (server on 4011)
just test-quality      # browser matrix sweep (MongoDB, gateway, client build)
just test-resilience   # outage and recovery; stops and restarts services
```

The quality and resilience suites start their own API server on port 4011
and a preview on 4187, so stop any other server on those ports first. They
read the real index and never sign or spend.

## Bundle

Initial load (the HTML's script, preloads and CSS): **10 files,
196.6 kB gzip** (171.2 kB Brotli, 615.1 kB raw); target under
500 kB gzip. No heavy feature is in the initial load: the 3D scene, the Risk
Lab charts and the assistant, and wallet signing load with their routes.

| Largest lazy chunk | gzip |
| --- | --- |
| `three-vendor` | 241.4 kB |
| `risk-page` | 145.8 kB |
| `scene3d` | 14.1 kB |
| `model-BaZqMc` | 13.5 kB |

The 3D vendor chunk (three.js, React Three Fiber and Drei) loads only when a
visualizer opens. It is cached by the service worker on first use, not at
install. Each page probes WebGL once and falls back to the 2D view without it.

## API latency

sequential GETs after one warm-up, 220 ms apart, from the same host (loopback); server, MongoDB and gateway on this machine. Hardware: 11th Gen Intel(R) Core(TM) i7-11700K @ 3.60GHz, 16 threads, 32 GB, Windows
10.0.26300. Target p95 under 500 ms for indexed reads.

| Indexed read (MongoDB) | n | p50 ms | p95 ms | max ms |
| --- | --- | --- | --- | --- |
| `/api/v1/network` | 60 | 2.1 | 2.7 | 3.1 |
| `/api/v1/offers?limit=20` | 60 | 2.7 | 3.1 | 3.8 |
| `/api/v1/protection-offers?offerRef=…&limit=20` | 60 | 2.6 | 3 | 3.5 |
| `/api/v1/loans?limit=20` | 60 | 3.8 | 4.5 | 5 |
| `/api/v1/loans/…` | 60 | 3.9 | 4.5 | 6 |
| `/api/v1/analytics` | 60 | 4.7 | 5.7 | 6.7 |
| `/api/v1/listings?limit=20` | 60 | 2.7 | 3.2 | 5.7 |
| `/health/ready` | 60 | 1.1 | 1.3 | 1.8 |

| Provider read (Preprod gateway) | n | p50 ms | p95 ms | max ms |
| --- | --- | --- | --- | --- |
| `/api/v1/protocol-parameters` | 15 | 98.8 | 118.6 | 118.6 |
| `/api/v1/utxos/<vault>` | 15 | 9.7 | 24.6 | 24.6 |

Provider reads depend on the relay and Ogmios; protocol parameters are not
cached by the server, so they show the relay round trip.

## Browser matrix

Every product route (21, with real Preprod IDs) in Chromium, Firefox and
WebKit on desktop and in Pixel 7 and iPhone 14 emulation. Per route: axe
WCAG 2.1 A/AA, horizontal overflow, broken or placeholder values on screen
(NaN, undefined, TODO and similar), and on desktop a visible focus indicator
on the first eight Tab stops. Chromium also loads every route with reduced
motion requested and checks that no animation keeps running.

Result: no axe violation of any impact in any browser, no overflow, no
broken value, every focused element visibly marked, no running animation
under reduced motion. WebKit's Tab key skips links (Safari's default), so it
reports fewer focus stops.

Every route, including the explorer's live 3D agreement view, gets the full
axe scan in all five browsers; a crashed tab fails the run, with no retry.
axe reads ARIA references (`aria-labelledby`, `aria-describedby` and the
other idref attributes) from the attribute rather than from the
element-reference properties such as `element.ariaLabelledByElements`.
Firefox (Playwright's build and Mozilla's release 162 alike) has a
null-pointer bug in that getter: a symbolicated minidump showed the content
process crashing in `Element::GetAttrAssociatedElementsForBindings` when axe
read it on the agreement page. The app sets references only as attributes;
in Chromium, which supports the properties, every route also checks that no
element carries a reference its attribute lacks (`referencesBeyondAttributes`
in the Chromium sweep results), so reading the attribute sees the same references.

## Outage and recovery

| Case | Behaviour |
| --- | --- |
| MongoDB stopped | Indexed reads answer 503 `STALE_INDEX` (retryable) and so does `/health/ready`; provider reads still answer; the market shows an alert with Try again, never an empty list. After restart the index serves again, readiness answers 200 and Try again clears the alert. |
| Gateway stopped | Provider reads answer 503 `PROVIDER_UNAVAILABLE`; indexed reads keep answering, marked stale. Recovers when the gateway returns. |
| Rate limit | After 300 reads in a minute the API answers 429 `RATE_LIMITED` with `Retry-After`. The app shows "Chain data is unavailable" with the reason and Try again, and recovers after the window. |
| Spent input | A build naming an input that is already spent answers 409 `UTXO_SPENT`, retryable, with no transaction. |
| Wallet changes | Account switch, wrong network, another testnet, declined or altered signatures and inputs spent after review are refused (wallet suite). A failed Preprod lookup at connect is retried every 4 s until the wallet is verified. |
| Rollback | The live stream reports a rollback and where the index rejoined (API tests); notifications above it stay flagged until re-read (PWA suite). |
| Invalid configuration | Mainnet, a non-loopback gateway, an unknown provider, a manifest outside `deployments/` and a client origin with a path each stop the server before it listens, without printing the secret. A missing manifest starts the server, but readiness answers 503 and builds refuse. |

`/health` is liveness: the process serves requests. `/health/ready` requires
the deployment manifest and, when a MongoDB index is configured, a reachable
index whose indexer has advanced in the last five minutes; otherwise it
answers 503 `STALE_INDEX` with the reason. Its body reports the indexed and
tip heights. Provider reads keep working while the index is down, and each
indexed route says it is stale.

## Scans

- Secrets: every Git-tracked file is checked for extended or signing keys,
  PEM keys, Blockfrost project IDs, bearer tokens, seed variables with
  values, 24-word mnemonics and user-profile paths; the production bundle is
  checked for server variable names.
- HTTP: CSP `default-src 'none'` with `frame-ancestors 'none'`, `nosniff`,
  `X-Frame-Options`, `Referrer-Policy: no-referrer`, CORP and HSTS; no
  `X-Powered-By`; CORS only for the configured client origin.
- Injection: NoSQL operators, prototype keys, script and traversal payloads,
  unknown keys, oversized and malformed bodies and a caller-chosen provider host are refused with the error
  envelope and a request ID, without echoing input or leaking internals.
- Dependencies: `npm audit` over the workspace.

`tests/adversarial/owasp.mjs` writes the results to `owasp.json` and exits
non-zero on any finding.
