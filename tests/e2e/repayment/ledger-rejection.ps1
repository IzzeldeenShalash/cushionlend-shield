# Runs one settlement ledger-rejection case against a live Preprod agreement.
# The lender and borrower test seeds are decrypted in memory and passed only
# to the child process; nothing secret is printed.
param(
  [Parameter(Mandatory)][ValidateSet('early-claim','wrong-role-claim','late-repay')][string]$Case,
  [Parameter(Mandatory)][string]$LoanRef,
  [Parameter(Mandatory)][string]$LoanId,
  [string]$Out = 'D:\Projects\CushionLend Shield\evidence\stages\29\ledger-rejection.jsonl',
  [string]$Gateway = 'http://127.0.0.1:4888/api/v1/')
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
$env:SHIELD_LENDER_SEED = Read-Seed "$tools\stage24-wallet\wallet.dpapi"
$env:SHIELD_BORROWER_SEED = Read-Seed "$tools\stage28-wallet\borrower.dpapi"
Set-Location 'D:\Projects\CushionLend Shield'
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
$ErrorActionPreference = 'Continue'
& node --import tsx scripts/ledger-rejection.ts $Case $LoanRef $LoanId $Out 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
Remove-Item Env:SHIELD_LENDER_SEED, Env:SHIELD_BORROWER_SEED
"LEDGER-REJECTION-EXIT $code"
exit $code
