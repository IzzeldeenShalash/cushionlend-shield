# Runs the real Preprod settlement flow. The test seeds are decrypted in
# memory and passed only to the Playwright child process; nothing is printed.
param([string]$Gateway = 'http://127.0.0.1:4888/api/v1/', [switch]$Finish, [string]$Evidence = '')
$ErrorActionPreference = 'Stop'
$tools = 'D:\Projects\.cushionlend-shield-tools'
$env:PATH = "$tools\node-v22.23.5-win-x64;$env:PATH"
$env:PLAYWRIGHT_BROWSERS_PATH = "$tools\playwright-browsers"
$env:TEMP = "$tools\temp"; $env:TMP = "$tools\temp"
$env:PREPROD_GATEWAY_URL = $Gateway
$env:SHIELD_REPAY_REAL = '1'
if ($Evidence) { $env:SHIELD_REPAY_EVIDENCE = $Evidence } else { Remove-Item Env:SHIELD_REPAY_EVIDENCE -ErrorAction SilentlyContinue }
if ($Finish) { $env:SHIELD_REPAY_FINISH = '1' } else { Remove-Item Env:SHIELD_REPAY_FINISH -ErrorAction SilentlyContinue }
function Read-Seed([string]$path) {
  $secure = (Get-Content -Raw $path).Trim() | ConvertTo-SecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
$env:SHIELD_TEST_WALLET_SEED = Read-Seed "$tools\stage24-wallet\wallet.dpapi"
$env:SHIELD_PROTECTOR_SEED = Read-Seed "$tools\stage27-wallet\protector.dpapi"
$env:SHIELD_BORROWER_SEED = Read-Seed "$tools\stage28-wallet\borrower.dpapi"
Set-Location 'D:\Projects\CushionLend Shield\client'
$ErrorActionPreference = 'Continue'
& npx.cmd playwright test -c ../tests/e2e/repayment/playwright.config.mjs 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
Remove-Item Env:SHIELD_TEST_WALLET_SEED, Env:SHIELD_PROTECTOR_SEED, Env:SHIELD_BORROWER_SEED
"REPAY-REAL-EXIT $code"
exit $code
