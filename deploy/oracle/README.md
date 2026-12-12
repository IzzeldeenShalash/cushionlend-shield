# Hosting on an Oracle Cloud free server

One Always Free server runs the whole app on Preprod, and the AI model comes from your own PC:

```
visitor ──HTTPS──▶ Caddy (80/443) ──▶ client files
                         └────────▶ API 127.0.0.1:4000 ──▶ Koios (Preprod)
                                       ├─▶ MongoDB 127.0.0.1:27017 ◀── indexer
                                       └─▶ 127.0.0.1:11434 ══SSH tunnel══▶ your PC's Ollama
```

- **Public:** only Caddy, on ports 80 and 443. It gets and renews the HTTPS certificate by itself.
- **Loopback only:** the API, MongoDB and the indexer stay on loopback, as on a development machine.
- **The model:** your PC opens an SSH connection out to the server, and the model appears on the server's `127.0.0.1:11434`.
  - The tunnel's user, `modeltunnel`, may only listen on that one address. It gets no shell and no other forwarding.
  - While your PC or the tunnel is off, the AI features say the model is unavailable. Everything else keeps working.

## 1. Free address (DuckDNS)

1. Sign in at [duckdns.org](https://www.duckdns.org) with GitHub or Google.
2. Add a subdomain, for example `cushionlend`. That gives you `cushionlend.duckdns.org`.
3. After step 2 below, put the server's public IP in its **current ip** box and press **update ip**.

## 2. The server (Oracle Cloud Always Free)

1. Sign up at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/).
   - A card is asked for to check identity. Always Free resources are not charged.
   - Pick a home region near you. The free Arm servers are only in your home region.
2. Go to **Compute → Instances → Create instance**:
   - **Image:** Canonical Ubuntu 24.04.
   - **Shape:** Ampere `VM.Standard.A1.Flex`, 4 OCPU and 24 GB of memory. That is the free allowance; the console marks it "Always Free-eligible".
   - **Networking:** keep "Assign a public IPv4 address".
   - **SSH keys:** choose "Generate a key pair" and **save the private key** to `D:\Projects\.cushionlend-shield-tools\oracle\`.
   - Create it. If the region says *out of capacity*, try another availability domain or try again later.
3. Open the web ports:
   1. Open the instance's subnet, then its **Default Security List**.
   2. Choose **Add Ingress Rules**.
   3. Set source `0.0.0.0/0` and protocol TCP.
   4. Add two rules, one for destination port 80 and one for 443.

## 3. Install

Run these from the repo root on your PC. Use your own public IP and domain:

```powershell
$ip = "<public IP>"; $domain = "cushionlend.duckdns.org"
$key = "D:\Projects\.cushionlend-shield-tools\oracle\<saved key>.key"
scp -i $key blueprint/plutus.json ubuntu@${ip}:/tmp/plutus.json
scp -i $key -r deploy/oracle ubuntu@${ip}:/tmp/deploy
ssh -i $key ubuntu@$ip "sudo install -d -m 0750 /etc/cushionlend && sudo install -m 0644 /tmp/plutus.json /etc/cushionlend/plutus.json && sudo bash /tmp/deploy/setup.sh $domain"
```

The script does the following:

1. Installs Node.js 22.23.5 (checksum-verified), MongoDB 8.0 and Caddy.
2. Clones this repo into `/opt/cushionlend` and builds it.
3. Writes `/etc/cushionlend/shield.env`, readable only by root and the app.
4. Starts the indexer, the API and Caddy as services, and opens ports 80 and 443 in the server's firewall.

Run it again at any time to update to the latest `main`.

Then add your settings on the server with `sudo nano /etc/cushionlend/shield.env`:

- `KOIOS_API_TOKEN`: a free Koios account token. It allows 50,000 requests a day; the public tier allows 5,000.
- `OLLAMA_MODEL_DIGEST`: your model's digest. Get it on your PC with `(Invoke-RestMethod http://127.0.0.1:11434/api/tags).models | ? name -eq qwen3:8b | % digest`.

Finally, restart the services with `sudo systemctl restart cushionlend-api cushionlend-indexer`.

## 4. The model tunnel (your PC)

1. Make the tunnel key and copy the line it prints:

   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\oracle\pc\new-tunnel-key.ps1
   ```

2. On the server, add that line to the tunnel user's keys:

   ```bash
   echo '<the printed line>' | sudo tee -a /home/modeltunnel/.ssh/authorized_keys
   ```

3. Start the tunnel whenever the AI should be available. Double-click `deploy\oracle\pc\Start-ModelTunnel.cmd`, or run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\oracle\pc\model-tunnel.ps1 -Server cushionlend.duckdns.org
   ```

   It reconnects by itself, and Ctrl+C stops it. Ollama must be running on the PC with `qwen3:8b` pulled.

## Check and maintain

- **Is it up?** Open `https://<domain>/health` for the API and `https://<domain>/status` for the app.
- **Logs:** `journalctl -u cushionlend-api -f`, and the same with `cushionlend-indexer` or `caddy`.
- **Is the model reachable?** On the server, `curl -s 127.0.0.1:11434/api/version` answers only while the tunnel is up.
