# Demo hosting on Cloudflare (free, no card)

This puts the website at `https://<project>.pages.dev`, served by Cloudflare Pages. The API, MongoDB, the indexer and the AI model run on your PC:

```
browser ─▶ Cloudflare Pages (static client)
              └─ /api, /health ─▶ Pages Function ─▶ quick tunnel ─▶ origin proxy 127.0.0.1:8787 ─▶ API 127.0.0.1:4000
                                                                                                   ├─▶ MongoDB 127.0.0.1:27017 ◀─ indexer
                                                                                                   └─▶ Ollama 127.0.0.1:11434
```

- **Nothing on the PC is exposed.** cloudflared connects out to Cloudflare, and every service listens on loopback only.
- **The origin proxy guards the API.** It refuses requests without a secret that only the Pages Function knows. The secret is new at each start and is stored as a Pages secret.
- **Visitors are told apart.** The proxy names each visitor to the API from Cloudflare's `CF-Connecting-IP`, and the API runs with `TRUST_PROXY=loopback`.
- **Quick tunnels have no live event stream.** The function answers `/api/v1/events` with 204 No Content, and the app refreshes on its timers instead.
- **Quick tunnels are meant for testing.** They have no uptime guarantee and allow up to 200 requests in flight. That's fine for a demo; use a named tunnel on your own domain for anything longer.

## Run it

1. Create a free Cloudflare account at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
2. Install the tools into `D:\Projects\.cushionlend-shield-tools\cloudflare`: `cloudflared.exe`, and `wrangler` in its own `wrangler\` npm folder.
3. Start Ollama with the model named in `.env`.
4. Double-click `deploy\cloudflare\Start-Hosting.cmd`. The first time, a browser tab asks you to allow Wrangler; click **Allow**.
   - It builds the app, then starts the API, the indexer, the origin proxy and the tunnel.
   - The build is for the site's own address (`SHIELD_SITE_URL`), so a shared link shows the large preview card (`client/public/social-card.jpg`) with the title and description.
   - It publishes the site and prints `LIVE: https://<project>.pages.dev`.
5. Keep the window open and the PC awake. Ctrl+C stops the server side; while it is off, the site loads but says the demo server is offline.

There are three optional settings:

- **A free Koios account token** (50,000 requests a day instead of 5,000). Store it DPAPI-encrypted for the current user as `cloudflare\koios.dpapi`. Without one, the indexer checks the tip once a minute so the public allowance lasts the day.
- **Chain reads from this PC, with no daily limit:** double-click `Start-Hosting-Relay.cmd` (or pass `-Relay`). It starts the Preprod relay in the D: WSL instance ([docs/operations/preprod.md](../../docs/operations/preprod.md)) and waits until it has caught up with the network. That takes minutes after a day off and longer after weeks. Then it starts the gateway on `127.0.0.1:4888` and points the API and the indexer at it. Closing the window stops the relay cleanly.
- **Starting again without rebuilding:** pass `-SkipBuild`.
