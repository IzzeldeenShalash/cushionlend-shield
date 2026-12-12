# Runs the balanced malicious transactions on Preprod. The test
# seeds are decrypted in memory and passed only to the Node child process;
# nothing is printed. Needs the relay, the loopback gateway, MongoDB, the
# indexer and the API server on 127.0.0.1:4011.
param(
  [string]$Out = 'D:\Projects\CushionLend Shield\evidence\preprod-attacks\core.json',
  [string]$Gateway = 'http://127.0.0.1:4888/api/v1/',
  [ValidateSet('stage37', 'followup', 'settlement', 'probe')][string]$Suite = 'stage37'
)
$ErrorActionPreference = 'Stop'
$tools = 'D:\Projects\.cushionlend-shield-tools'
$env:PATH = "$tools\node-v22.23.5-win-x64;$env:PATH"
$env:TEMP = "$tools\temp"; $env:TMP = "$tools\temp"
$env:PREPROD_GATEWAY_URL = $Gateway
function Read-Seed([string]$path) {
  $secure = (Get-Content -Raw $path).Trim() | ConvertTo-SecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
$env:SHIELD_TEST_WALLET_SEED = Read-Seed "$tools\stage24-wallet\wallet.dpapi"
$env:SHIELD_PROTECTOR_SEED = Read-Seed "$tools\stage27-wallet\protector.dpapi"
$env:SHIELD_BORROWER_SEED = Read-Seed "$tools\stage28-wallet\borrower.dpapi"
# The follow-up suite's position buyer (a fourth key).
if ($Suite -eq 'followup') { $env:SHIELD_BUYER_SEED = Read-Seed "$tools\stage28-wallet\protector3.dpapi" }
Set-Location 'D:\Projects\CushionLend Shield'
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
$ErrorActionPreference = 'Continue'
& node --import tsx scripts/adversarial/preprod-ledger.ts $Out $Suite 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
Remove-Item Env:SHIELD_TEST_WALLET_SEED, Env:SHIELD_PROTECTOR_SEED, Env:SHIELD_BORROWER_SEED
Remove-Item Env:SHIELD_BUYER_SEED -ErrorAction SilentlyContinue
"ADVERSARIAL-EXIT $code"
exit $code
