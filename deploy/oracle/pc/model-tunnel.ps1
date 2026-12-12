# Keeps this PC's Ollama reachable by the CushionLend server as its own
# 127.0.0.1:11434, through a restricted SSH tunnel (user "modeltunnel", which
# may only listen there). Nothing on this PC is opened to the internet: the
# connection goes out to the server. Reconnects by itself; stop with Ctrl+C.
#
#   powershell -ExecutionPolicy Bypass -File model-tunnel.ps1 -Server cushionlend.duckdns.org
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$Key = "D:\Projects\.cushionlend-shield-tools\model-tunnel\id_ed25519",
  [string]$KnownHosts = "D:\Projects\.cushionlend-shield-tools\model-tunnel\known_hosts"
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $Key)) { throw "No tunnel key at $Key. Run new-tunnel-key.ps1 first." }
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 5 | Out-Null
} catch { Write-Warning "Ollama is not answering on 127.0.0.1:11434; start Ollama, the tunnel will still connect." }
while ($true) {
  Write-Host "$(Get-Date -Format HH:mm:ss) connecting to $Server ..."
  & ssh.exe -N -T -i $Key `
    -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes `
    -o ServerAliveInterval=20 -o ServerAliveCountMax=3 `
    -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$KnownHosts" `
    -R 127.0.0.1:11434:127.0.0.1:11434 "modeltunnel@$Server"
  Write-Host "$(Get-Date -Format HH:mm:ss) tunnel closed (exit $LASTEXITCODE); retrying in 5 s"
  Start-Sleep -Seconds 5
}
