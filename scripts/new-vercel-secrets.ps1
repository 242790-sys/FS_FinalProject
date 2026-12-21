<#
.SYNOPSIS
  Creates the random secrets the Vercel projects need and puts each one on the clipboard,
  one at a time, so it can be pasted straight into Vercel. Nothing is printed or saved.

.DESCRIPTION
  Values (each 48 random bytes, base64url, 64 characters):
    AI_SERVICE_TOKEN    sonder-ai AND sonder-api (the same value in both)
    JWT_ACCESS_SECRET   sonder-api
    JWT_REFRESH_SECRET  sonder-api

  For each one: paste it into Vercel -> the project -> Settings -> Environment Variables
  (Production, mark it Sensitive), then press Enter here. The clipboard is cleared at the end.
  Running the script again creates new values; any value already in Vercel must then be
  replaced everywhere it is used.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\new-vercel-secrets.ps1
#>
$ErrorActionPreference = 'Stop'

function New-Secret {
  $bytes = New-Object byte[] 48
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Copy-ForVercel([string]$Value, [string]$Key, [string]$Project) {
  Set-Clipboard -Value $Value
  Write-Host ''
  Write-Host "Copied $Key. Paste it into Vercel project '$Project' as $Key (Production, Sensitive)."
  [void](Read-Host 'Press Enter when it is saved')
}

$aiToken = New-Secret
try {
  Copy-ForVercel $aiToken 'AI_SERVICE_TOKEN' 'sonder-ai'
  Copy-ForVercel $aiToken 'AI_SERVICE_TOKEN' 'sonder-api'
  Copy-ForVercel (New-Secret) 'JWT_ACCESS_SECRET' 'sonder-api'
  Copy-ForVercel (New-Secret) 'JWT_REFRESH_SECRET' 'sonder-api'
} finally {
  Set-Clipboard -Value ' '
  $aiToken = $null
  Write-Host ''
  Write-Host 'Clipboard cleared. No value was printed or saved.'
}
