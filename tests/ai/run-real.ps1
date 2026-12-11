# Runs the actual local-inference test against the pinned Ollama model on
# loopback. No secrets are involved: prompts hold synthetic scenario facts.
param([string]$Model = 'qwen3:8b', [string]$Digest = '500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41')
$ErrorActionPreference = 'Stop'
$tools = 'D:\Projects\.cushionlend-shield-tools'
$env:PATH = "$tools\node-v22.23.5-win-x64;$env:PATH"
$env:TEMP = "$tools\temp"; $env:TMP = "$tools\temp"
$env:SHIELD_AI_REAL = '1'
$env:OLLAMA_MODEL = $Model
$env:OLLAMA_MODEL_DIGEST = $Digest
Set-Location 'D:\Projects\CushionLend Shield\server'
$ErrorActionPreference = 'Continue'
& node --test ../tests/ai/inference.test.mjs 2>&1 | ForEach-Object { "$_" }
$code = $LASTEXITCODE
"AI-REAL-EXIT $code"
exit $code
