# Shared helpers for backup-db.ps1 / restore-db.ps1. Dot-source only.
# Reads DATABASE_URL from backend/.env without ever printing it; the password is handed to
# child processes through the PGPASSWORD environment variable only (set and removed around
# each call), never on a command line.

function Get-SonderDbConfig {
  param([string]$EnvFile)
  if (-not (Test-Path $EnvFile)) { throw "backend/.env not found ($EnvFile). Copy backend/.env.example first." }
  $line = Get-Content $EnvFile | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
  if (-not $line) { throw 'DATABASE_URL is not set in backend/.env' }
  $url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")
  if ($url -notmatch '^postgres(?:ql)?://([^:@/]+)(?::([^@]*))?@([^:/?]+)(?::(\d+))?/([^?]+)') {
    throw 'Could not parse DATABASE_URL in backend/.env (expected postgres://user:password@host:port/db).'
  }
  [pscustomobject]@{
    User     = [Uri]::UnescapeDataString($Matches[1])
    Password = if ($Matches[2]) { [Uri]::UnescapeDataString($Matches[2]) } else { '' }
    Host     = $Matches[3]
    Port     = if ($Matches[4]) { $Matches[4] } else { '5432' }
    Database = [Uri]::UnescapeDataString($Matches[5])
  }
}

function Find-PgTool {
  param([string]$Name)
  $found = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\$Name.exe" -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.FullName -replace '.*PostgreSQL\\(\d+)\\.*', '$1') } -Descending |
    Select-Object -First 1
  if ($found) { return $found.FullName }
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw "$Name not found. Install the PostgreSQL client tools or add their bin folder to PATH."
}

# Runs a PostgreSQL tool with PGPASSWORD set for that process only.
function Invoke-PgTool {
  param([string]$Exe, [string[]]$Arguments, $Db)
  $previous = $env:PGPASSWORD
  try {
    $env:PGPASSWORD = $Db.Password
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$(Split-Path -Leaf $Exe) exited with code $LASTEXITCODE" }
  } finally {
    if ($null -eq $previous) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue } else { $env:PGPASSWORD = $previous }
  }
}
