# Repays (or claims) one Preprod agreement through the off-chain CLI with the
# Shield API and MongoDB stopped. The signer seed is decrypted in memory and
# passed only to the child process; nothing secret is printed.
param(
  [Parameter(Mandatory)][string]$LoanRef,
  [Parameter(Mandatory)][string]$LoanId,
  [ValidateSet('repay','default')][string]$Action = 'repay',
  [ValidateSet('borrower','lender')][string]$Signer = 'borrower',
  [string]$Out = 'D:\Projects\CushionLend Shield\evidence\stages\29\direct-exit.jsonl',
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
$env:SHIELD_SIGNER_SEED = if ($Signer -eq 'lender') { Read-Seed "$tools\stage24-wallet\wallet.dpapi" } else { Read-Seed "$tools\stage28-wallet\borrower.dpapi" }
Set-Location 'D:\Projects\CushionLend Shield'
New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
$ErrorActionPreference = 'Continue'
& node --import tsx scripts/direct-exit.ts $LoanRef $LoanId $Action $Out 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
Remove-Item Env:SHIELD_SIGNER_SEED
"DIRECT-EXIT $code"
exit $code
