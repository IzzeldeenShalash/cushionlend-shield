# Makes the tunnel's own SSH key on D: and prints its public half, to add to
# /home/modeltunnel/.ssh/authorized_keys on the server. The key can only open
# the model tunnel: the server refuses a shell and any other forwarding.
param([string]$Dir = "D:\Projects\.cushionlend-shield-tools\model-tunnel")
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $Dir | Out-Null
$key = Join-Path $Dir "id_ed25519"
if (-not (Test-Path $key)) {
  & ssh-keygen.exe -q -t ed25519 -N '""' -C "cushionlend-model-tunnel" -f $key
  # Windows OpenSSH refuses a private key that other accounts can read.
  & icacls.exe $key /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null
}
Get-Content "$key.pub"
