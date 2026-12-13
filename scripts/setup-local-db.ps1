# Creates the local "sonder" role and the sonder + sonder_test databases on a locally
# installed PostgreSQL, using the credentials in backend/.env.
# You will be prompted for the password of the "postgres" superuser.
#
# Usage (from the Project folder):
#   powershell -ExecutionPolicy Bypass -File scripts/setup-local-db.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root 'backend/.env'
if (-not (Test-Path $envFile)) { throw "backend/.env not found. Copy backend/.env.example to backend/.env first." }

$line = Get-Content $envFile | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
if ($line -notmatch '^DATABASE_URL=postgres(?:ql)?://([^:]+):([^@]+)@([^:/]+):(\d+)/(.+)$') { throw 'Could not parse DATABASE_URL in backend/.env' }
$user = $Matches[1]; $pw = $Matches[2]; $dbHost = $Matches[3]; $port = $Matches[4]; $db = $Matches[5]

$psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $psql) { $psql = Get-Command psql -ErrorAction Stop }
$psqlPath = if ($psql.FullName) { $psql.FullName } else { $psql.Source }

$sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$user') THEN
    CREATE ROLE $user LOGIN PASSWORD '$pw';
  ELSE
    ALTER ROLE $user WITH LOGIN PASSWORD '$pw';
  END IF;
END `$`$;
SELECT 'CREATE DATABASE $db OWNER $user' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$db')\gexec
SELECT 'CREATE DATABASE ${db}_test OWNER $user' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${db}_test')\gexec
\c $db
CREATE EXTENSION IF NOT EXISTS citext;
\c ${db}_test
CREATE EXTENSION IF NOT EXISTS citext;
"@

$tmp = New-TemporaryFile
Set-Content -Path $tmp -Value $sql -Encoding ascii
try {
  & $psqlPath -h $dbHost -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -f $tmp
  if ($LASTEXITCODE -ne 0) { throw "psql exited with $LASTEXITCODE" }
  Write-Host "Done: role '$user', databases '$db' and '${db}_test' are ready." -ForegroundColor Green
} finally {
  Remove-Item $tmp -ErrorAction SilentlyContinue
}
