# Runs the actual local-inference tests against the pinned Ollama model on
# loopback: the assistant's scenario explanations (inference.test.mjs) and
# the newer features (inference-features.test.mjs). No secrets are involved:
# prompts hold synthetic facts only. -Only explain|features runs one file.
param(
  [string]$Model = 'qwen3:8b',
  [string]$Digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41',
  [ValidateSet('all', 'explain', 'features')][string]$Only = 'all'
)
$ErrorActionPreference = 'Stop'
$tools = 'D:\Projects\.cushionlend-shield-tools'
$env:PATH = "$tools\node-v22.23.5-win-x64;$env:PATH"
$env:TEMP = "$tools\temp"; $env:TMP = "$tools\temp"
$env:SHIELD_AI_REAL = '1'
$env:OLLAMA_MODEL = $Model
$env:OLLAMA_MODEL_DIGEST = $Digest
$files = @{
  all = @('../tests/ai/inference.test.mjs', '../tests/ai/inference-features.test.mjs')
  explain = @('../tests/ai/inference.test.mjs')
  features = @('../tests/ai/inference-features.test.mjs')
}[$Only]
# Load the model first: a cold load from disk can take longer than the
# app's 120 s answer limit, which would make the first cases time out.
$load = @{ model = $Model; keep_alive = '15m' } | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:11434/api/generate' -ContentType 'application/json' -Body $load -TimeoutSec 600 | Out-Null
Set-Location 'D:\Projects\CushionLend Shield\server'
$ErrorActionPreference = 'Continue'
# One file at a time: the local model answers one request at a time.
& node --test --test-concurrency=1 @files 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
"AI-REAL-EXIT $code"
exit $code
