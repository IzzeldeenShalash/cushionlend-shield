# Configuration guide

CushionLend Shield reads one root `.env` (copied from [.env.example](../../.env.example); Git ignores the copy) and the process environment, which wins over the file. `just check-env` validates it exactly as the server does at startup and prints no values. A setting the server cannot accept stops startup with a message that names the field, never a fallback.

Secrets are server-side only. The client bundle gets the two `VITE_` values and nothing else; a canary test checks the built bundle for provider tokens. Test-wallet seeds are never configuration: the operator launchers decrypt them in memory for one child process (see [preprod.md](preprod.md)).

## Server and indexer

| Variable | Required | Accepted values | Read by | Notes |
| --- | --- | --- | --- | --- |
| `APP_NETWORK` | yes | `preprod` or `devnet` | server, indexer, doctor | Mainnet, Preview and unknown networks are refused. |
| `PROVIDER` | yes | `koios` or `gateway` on Preprod, `yaci` on devnet | server, indexer, off-chain CLI | Any other pairing with `APP_NETWORK` is refused. |
| `KOIOS_API_TOKEN` | no | Account token, 16–2048 of `A-Za-z0-9._-` | server | Optional Koios account token. Never logged or sent to the client. Public Koios is rate-limited. |
| `PREPROD_GATEWAY_URL` | with `PROVIDER=gateway` | `http://127.0.0.1:<port>/api/v1/` | server, indexer, scripts | Loopback HTTP only: the self-hosted relay's gateway (`scripts/preprod-gateway.ts`). |
| `INDEXER_URL` | with `PROVIDER=yaci` | Loopback HTTP URL | server, devnet tests | Written by `just -f devnet/Justfile dev`; do not hand-edit. |
| `DEPLOYMENT_MANIFEST` | yes | `deployments/<name>.json` | server, indexer | The verified [Preprod manifest](../../deployments/preprod.json). `just verify-deployment` checks it against the chain. |
| `PORT` | no (4000) | 1–65535 | server | `just frontend` points the client proxy at it. |
| `CLIENT_ORIGIN` | no (`http://localhost:5173`) | One HTTP(S) origin, no path | server (CORS) | Must be the origin the browser loads. |
| `MONGODB_URI` | no | `mongodb://127.0.0.1[:port]/[?options]` | server, indexer | Loopback, no credentials. Blank serves direct chain reads without the index; the index needs a single-node replica set (`?replicaSet=rs0`). |
| `MONGODB_DB` | no (`cushionlend_shield`) | 1–48 of `A-Za-z0-9_-` | server, indexer | Use a separate database per network. |
| `LOG_LEVEL` | no (`info`) | pino levels or `silent` | server | Logs never include request bodies, tokens or seeds. |

## Local AI Risk Assistant

| Variable | Required | Accepted values | Notes |
| --- | --- | --- | --- |
| `AI_ENABLED` | no (`true`) | `true` or `false` | `false` keeps only the rule-based guide. |
| `OLLAMA_BASE_URL` | no (`http://127.0.0.1:11434`) | Loopback HTTP URL | Remote model hosts are refused. |
| `OLLAMA_MODEL` | no | Model tag, for example `qwen3:8b` | Blank disables inference. |
| `OLLAMA_MODEL_DIGEST` | with `OLLAMA_MODEL` | 64-hex sha256 | A model whose digest differs is refused, so a different model is never used silently. |
| `AI_TIMEOUT_MS` | no (90000) | Integer 1–120000 | A timeout answers with the rule-based guide, labelled as such. |

## Phone notifications and weekly digest

All optional; with none set the features are off and the app says "Not configured on this server". Both need the index (`MONGODB_URI`).

| Variable | Required | Accepted values | Notes |
| --- | --- | --- | --- |
| `PUSH_VAPID_PUBLIC_KEY` | with the other two | 65-byte uncompressed P-256 point, base64url | Served to the browser to subscribe. Make a pair with `npm run push-keys -w server`, which prints the two lines and writes nothing. |
| `PUSH_VAPID_PRIVATE_KEY` | with the other two | 32-byte P-256 scalar, base64url | Must be the public key's pair, or startup stops. Never logged or served. |
| `PUSH_SUBJECT` | with the other two | `mailto:` or `https:` URL | The contact the push services see in the VAPID token. |
| `TELEGRAM_BOT_TOKEN` | no | Bot token from @BotFather | Turns on Telegram delivery of the weekly digest. The server polls the bot for link codes (no webhook) and never logs the token or a chat ID. |

Setting only some of the three push variables, or a pair that does not match, stops startup. See [Phone notifications and weekly digest](../api/README.md#phone-notifications-and-weekly-digest) for how a wallet subscribes and links a chat.

## Client (public)

| Variable | Required | Notes |
| --- | --- | --- |
| `VITE_APP_NETWORK` | yes | Must equal `APP_NETWORK`; the shell blocks with a wrong-network banner otherwise. |
| `VITE_API_BASE` | yes (`/api/v1`) | Same-origin path. The browser only talks to its own origin; Vite (dev) or the reverse proxy forwards to the API. |

## Scaffold connection seam

`CARDANO_NETWORK`, `INDEXER_URL`, `INDEXER_PORT`, `YACI_ADMIN_URL`, `NODE_SOCKET_PATH`, `OGMIOS_URL`, `TX_SUBMIT_URL`, `DOLOS_GRPC_URL` and `CARDANO_NODE_API_URL` belong to the generated components' `.env` seam (AGENTS.md, Golden rule 3). The devnet's `dev` writes them and `clean` clears them. Blank means "use the public fallback".

## Common setups

Preprod through public Koios, no index (the smallest working setup):

```sh
APP_NETWORK=preprod
PROVIDER=koios
DEPLOYMENT_MANIFEST=deployments/preprod.json
VITE_APP_NETWORK=preprod
VITE_API_BASE=/api/v1
```

Preprod through the self-hosted relay with the index (the configuration the Stage 25–39 evidence used):

```sh
APP_NETWORK=preprod
PROVIDER=gateway
PREPROD_GATEWAY_URL=http://127.0.0.1:4888/api/v1/
DEPLOYMENT_MANIFEST=deployments/preprod.json
MONGODB_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0
MONGODB_DB=cushionlend_shield_preprod
```

Run the indexer with the same variables (`node server/dist/indexer/main.js`; [indexer.md](indexer.md)), then `just frontend`.

## Checks

- `just doctor` prints which keys are set (never their values) and the tool versions against [toolchain.json](../../toolchain.json).
- `just check-env` builds the app and runs the server's own validation.
- `/health/ready` answers 200 only when the manifest is present and, with MongoDB configured, the index is reachable and fresh. Otherwise it answers 503 `STALE_INDEX` with the reason ([quality.md](quality.md)).
