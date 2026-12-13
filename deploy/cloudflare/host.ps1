# Hosts CushionLend Shield for a demo, with the website on Cloudflare Pages
# (https://<project>.pages.dev) and the API, MongoDB, the indexer and the AI
# model on this PC:
#
#   browser -> Pages (static client) -> Pages Function /api, /health
#           -> quick tunnel -> origin proxy 127.0.0.1:8787 (shared secret)
#           -> API 127.0.0.1:4000 -> MongoDB, Ollama, Koios (Preprod)
#
# With -Relay the chain reads come from this PC instead of Koios, with no
# daily limit: the Preprod relay (cardano-node and Ogmios in the D: WSL
# instance, docs/operations/preprod.md) and the gateway on 127.0.0.1:4888.
#
# Nothing on this PC listens beyond loopback: cloudflared connects out.
# Keep this window open (and the PC awake) while the site should be up;
# Ctrl+C or closing it stops everything this script started.
#
#   powershell -ExecutionPolicy Bypass -File deploy\cloudflare\host.ps1 [-Project cushionlend] [-SkipBuild] [-Relay]
param(
  [string]$Project = "cushionlend",
  [switch]$SkipBuild,
  # Read Preprod through the self-hosted relay instead of public Koios.
  [switch]$Relay,
  # The gateway follows the chain from this slot; it must precede the
  # deployment's first transaction (block 5,516,876, about slot 141,316,400).
  [long]$RelayStartSlot = 141300000
)
$ErrorActionPreference = "Stop"
$Repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$Tools = "D:\Projects\.cushionlend-shield-tools"
$Cf = "$Tools\cloudflare"
$Node = "$Tools\node-v22.23.5-win-x64\node.exe"
$Npm = "$Tools\node-v22.23.5-win-x64\npm.cmd"
$Cloudflared = "$Cf\cloudflared.exe"
$Wrangler = "$Cf\wrangler\node_modules\.bin\wrangler.cmd"
$Logs = "$Cf\logs"
New-Item -ItemType Directory -Force $Logs | Out-Null
foreach ($f in $Node, $Cloudflared, $Wrangler) { if (-not (Test-Path $f)) { throw "Missing $f" } }

# Wrangler keeps its login on D:, and sends no usage data.
$env:XDG_CONFIG_HOME = "$Cf\config"
$env:WRANGLER_SEND_METRICS = "false"
$env:NO_COLOR = "1"; $env:FORCE_COLOR = "0"; $env:WRANGLER_HIDE_BANNER = "true"
$env:PATH = "$Tools\node-v22.23.5-win-x64;$env:PATH"

function Step($text) { Write-Host "`n== $text" -ForegroundColor Magenta }
function Wait-Port($port, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}
# Windows PowerShell turns a native tool's stderr into errors; read it as text.
function Wr {
  $ErrorActionPreference = "Continue"
  $out = & $Wrangler @args 2>&1 | ForEach-Object { "$_" }
  $script:WrCode = $LASTEXITCODE
  $out
}
function Invoke-Wrangler {
  $ErrorActionPreference = "Continue"
  & $Wrangler @args 2>&1 | ForEach-Object { Write-Host "$_" }
  if ($LASTEXITCODE -ne 0) { throw "wrangler $($args -join ' ') failed" }
}

Step "Cloudflare login"
$who = (Wr whoami) -join "`n"
if ($WrCode -ne 0 -or $who -match "not authenticated|wrangler login") {
  Write-Host "A browser tab opens: sign in to Cloudflare and click Allow."
  Invoke-Wrangler login
}

Step "Pages project '$Project'"
$list = (Wr pages project list) -join "`n"
# Match the name between spaces: the table's box-drawing borders can arrive as
# letters (code page 437 mojibake), so they cannot anchor the match.
if ($list -notmatch "(?m)(^|\s)$([regex]::Escape($Project))(\s|$)") {
  # --force: create a classic Pages project, not Wrangler's Workers delegation.
  Invoke-Wrangler pages project create $Project --production-branch main --force
  $list = (Wr pages project list) -join "`n"
}
$domain = [regex]::Match($list, "$([regex]::Escape($Project))[a-z0-9-]*\.pages\.dev").Value
if (-not $domain) { $domain = "$Project.pages.dev" }
$Site = "https://$domain"
Write-Host "Site: $Site"

if (-not $SkipBuild) {
  Step "build"
  Push-Location $Repo
  try {
    $env:VITE_APP_NETWORK = "preprod"; $env:VITE_API_BASE = "/api/v1"; $env:SHIELD_SITE_URL = $Site
    $ErrorActionPreference = "Continue"
    & $Npm run --silent build:app; if ($LASTEXITCODE -ne 0) { throw "build failed" }
    & $Npm run --silent build -w cushionlend-shield-off-chain; if ($LASTEXITCODE -ne 0) { throw "off-chain build failed" }
  } finally {
    $ErrorActionPreference = "Stop"
    Remove-Item Env:VITE_APP_NETWORK, Env:VITE_API_BASE, Env:SHIELD_SITE_URL -ErrorAction SilentlyContinue
    Pop-Location
  }
}

$started = @()
try {
  Step "MongoDB and the model"
  if (-not (Wait-Port 27017 0)) {
    $started += Start-Process "$Tools\mongodb-9.0.9\bin\mongod.exe" -ArgumentList "--config", "$Tools\mongodb-data\mongod.yaml" -WindowStyle Hidden -PassThru
    if (-not (Wait-Port 27017 30)) { throw "MongoDB did not start" }
  }
  Write-Host "MongoDB on 127.0.0.1:27017"
  if (Wait-Port 11434 0) { Write-Host "Ollama on 127.0.0.1:11434" } else { Write-Warning "Ollama is not running: the AI features will say the model is unavailable." }

  # Settings for the API and the indexer, in this process only (the children
  # inherit them). The model settings come from the root .env.
  $dotenv = @{}
  Get-Content "$Repo\.env" -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_ -match '^(OLLAMA_MODEL|OLLAMA_MODEL_DIGEST|OLLAMA_BASE_URL|AI_ENABLED|AI_TIMEOUT_MS)=(.*)$') { $dotenv[$Matches[1]] = $Matches[2].Trim() }
  }
  if ($Relay) {
    Step "Preprod relay and gateway"
    $Distro = "CushionLend-Shield"
    $NodeDir = "$Tools\preprod-relay"
    $Ogmios = "http://127.0.0.1:1337"
    function Get-RelayGap {
      try {
        $r = Invoke-RestMethod $Ogmios -Method Post -ContentType "application/json" -Body '{"jsonrpc":"2.0","method":"queryLedgerState/tip"}' -TimeoutSec 5
        $wall = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - 1655683200
        return $wall - [long]$r.result.slot
      } catch { return $null }
    }
    if (-not (Wait-Port 1337 0)) {
      # Kept open in a hidden window: closing it would stop the WSL instance.
      $script:relayLauncher = Start-Process wsl.exe -ArgumentList "-d", $Distro, "--", "bash", "/mnt/d/Projects/.cushionlend-shield-tools/preprod-relay/run-node.sh" -WindowStyle Hidden -PassThru
    }
    # Catch up with the network: minutes after a day off, longer after weeks.
    $deadline = (Get-Date).AddHours(3); $shown = -1
    while ($true) {
      $gap = Get-RelayGap
      if ($null -ne $gap -and $gap -lt 600) { break }
      if ((Get-Date) -gt $deadline) { throw "The relay did not reach the tip within 3 hours; see /opt/shield-tools/preprod/node.log" }
      $h = if ($null -eq $gap) { -1 } else { [math]::Floor($gap / 3600) }
      if ($h -ne $shown) { Write-Host $(if ($h -lt 0) { "relay: opening its ledger..." } else { "relay: about $h h behind the network" }); $shown = $h }
      Start-Sleep -Seconds 20
    }
    Write-Host "relay: at the tip"
    $point = (& $Node "$NodeDir\start-point.mjs" "\\wsl.localhost\$Distro\opt\shield-tools\preprod\db" $RelayStartSlot) -split " "
    if ($point.Count -ne 2) { throw "No block found at or after slot $RelayStartSlot" }
    if (-not (Wait-Port 4888 0)) {
      $started += Start-Process $Node -ArgumentList "--import", "tsx", "scripts/preprod-gateway.ts", $Ogmios, $point[0], $point[1], "4888" -WorkingDirectory $Repo -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$Logs\gateway.log" -RedirectStandardError "$Logs\gateway.err.log"
    }
    # The gateway answers 503 until its follower reaches the tip.
    $ready = $false
    for ($i = 0; $i -lt 180 -and -not $ready; $i++) {
      try { $ready = (Invoke-WebRequest "http://127.0.0.1:4888/api/v1/tip" -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { Start-Sleep -Seconds 5 }
    }
    if (-not $ready) { throw "The gateway did not become ready; see $Logs\gateway.err.log" }
    Write-Host "Gateway on http://127.0.0.1:4888/api/v1/ (no daily limit)"
  }

  $settings = @{
    APP_NETWORK = "preprod"; PROVIDER = $(if ($Relay) { "gateway" } else { "koios" }); PORT = "4000"; TRUST_PROXY = "loopback"
    CLIENT_ORIGIN = $Site; DEPLOYMENT_MANIFEST = "deployments/preprod.json"
    MONGODB_URI = "mongodb://127.0.0.1:27017/?replicaSet=rs0"; MONGODB_DB = "cushionlend_shield"
    LOG_LEVEL = "info"; NODE_ENV = "production"
  }
  if ($Relay) { $settings["PREPROD_GATEWAY_URL"] = "http://127.0.0.1:4888/api/v1/" }
  foreach ($k in $dotenv.Keys) { $settings[$k] = $dotenv[$k] }
  foreach ($k in $settings.Keys) { Set-Item "Env:$k" $settings[$k] }
  # Optional Koios account token, kept DPAPI-encrypted on D: (koios.dpapi).
  if ($Relay) {
    Write-Host "Chain reads: the relay (Koios is not used)"
  } elseif (Test-Path "$Cf\koios.dpapi") {
    Add-Type -AssemblyName System.Security
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$Cf\koios.dpapi"), $null, "CurrentUser")
    $env:KOIOS_API_TOKEN = [Text.Encoding]::UTF8.GetString($bytes).Trim()
    Write-Host "Koios: account token"
  } else {
    # The public tier allows 5,000 requests a day: the indexer checks the
    # tip once a minute instead of every 10 s, leaving the rest to visitors.
    $env:INDEXER_IDLE_MS = "60000"
    Write-Host "Koios: public tier (5,000 requests a day); indexer checks the tip once a minute"
  }

  Step "API, indexer and origin proxy"
  $started += Start-Process $Node -ArgumentList "dist/index.js" -WorkingDirectory "$Repo\server" -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$Logs\api.log" -RedirectStandardError "$Logs\api.err.log"
  $started += Start-Process $Node -ArgumentList "dist/indexer/main.js" -WorkingDirectory "$Repo\server" -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$Logs\indexer.log" -RedirectStandardError "$Logs\indexer.err.log"
  Remove-Item Env:KOIOS_API_TOKEN -ErrorAction SilentlyContinue
  if (-not (Wait-Port 4000 60)) { throw "The API did not start; see $Logs\api.log" }
  $secret = -join ((1..48) | ForEach-Object { "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[(Get-Random -Maximum 57)] })
  $env:ORIGIN_SECRET = $secret
  $started += Start-Process $Node -ArgumentList "`"$PSScriptRoot\origin-proxy.mjs`"", "8787", "4000" -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$Logs\proxy.log" -RedirectStandardError "$Logs\proxy.err.log"
  Remove-Item Env:ORIGIN_SECRET
  if (-not (Wait-Port 8787 20)) { throw "The origin proxy did not start; see $Logs\proxy.err.log" }

  Step "tunnel"
  Remove-Item "$Logs\tunnel.log" -ErrorAction SilentlyContinue
  $started += Start-Process $Cloudflared -ArgumentList "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8787" -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$Logs\tunnel.out.log" -RedirectStandardError "$Logs\tunnel.log"
  $origin = $null
  for ($i = 0; $i -lt 60 -and -not $origin; $i++) {
    Start-Sleep -Seconds 1
    $m = Select-String -Path "$Logs\tunnel.log" -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $origin = $m.Matches[0].Value }
  }
  if (-not $origin) { throw "The tunnel did not start; see $Logs\tunnel.log" }
  Write-Host "Tunnel: $origin"
  for ($i = 0; $i -lt 30; $i++) {
    try { $r = Invoke-WebRequest "$origin/health" -Headers @{ "x-shield-origin" = $secret } -UseBasicParsing -TimeoutSec 10; if ($r.StatusCode -eq 200) { break } } catch { Start-Sleep -Seconds 2 }
  }

  Step "publish the site"
  $stage = "$Cf\stage"
  if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
  New-Item -ItemType Directory -Force "$stage\site" | Out-Null
  Copy-Item -Recurse "$Repo\client\dist\app\*" "$stage\site"
  Copy-Item "$PSScriptRoot\_routes.json", "$PSScriptRoot\_headers" "$stage\site"
  Copy-Item -Recurse "$PSScriptRoot\functions" "$stage\functions"
  @"
name = "$Project"
pages_build_output_dir = "./site"
compatibility_date = "2026-11-01"

[vars]
ORIGIN_URL = "$origin"
"@ | Set-Content -Encoding ascii "$stage\wrangler.toml"
  Push-Location $stage
  try {
    # From a short-lived JSON file: piping text into wrangler.cmd adds a line
    # ending, and the stored secret then never matches the proxy's.
    $secretFile = "$Cf\origin-secret.json"
    try {
      [IO.File]::WriteAllText($secretFile, (@{ ORIGIN_SECRET = $secret } | ConvertTo-Json -Compress))
      $ErrorActionPreference = "Continue"
      & $Wrangler pages secret bulk $secretFile --project-name $Project 2>&1 | Out-Null
      $code = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = "Stop"
      Remove-Item $secretFile -Force -ErrorAction SilentlyContinue
    }
    if ($code -ne 0) { throw "could not store the origin secret" }
    Invoke-Wrangler pages deploy --project-name $Project --branch main --commit-dirty=true
  } finally { Pop-Location }

  Step "check"
  $ok = $false
  for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
    try { $ok = (Invoke-WebRequest "$Site/health" -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { Start-Sleep -Seconds 3 }
  }
  if ($ok) { Write-Host "`nLIVE: $Site" -ForegroundColor Green } else { Write-Warning "The site is published but $Site/health does not answer yet." }
  Write-Host "Logs: $Logs. Keep this window open; Ctrl+C stops the site's server side."
  while ($true) {
    Start-Sleep -Seconds 30
    foreach ($p in $started) { if ($p.HasExited) { Write-Warning "$($p.ProcessName) (pid $($p.Id)) stopped; see $Logs" } }
  }
} finally {
  foreach ($p in $started) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
  if ($script:relayLauncher) {
    # A clean stop, so the node writes a ledger snapshot and restarts fast.
    & wsl.exe -d CushionLend-Shield -- bash /mnt/d/Projects/.cushionlend-shield-tools/preprod-relay/stop-node.sh | Out-Null
  }
  Write-Host "Stopped."
}
