<#
.SYNOPSIS
  Restores a Sonder backup made by backup-db.ps1 (pg_dump custom format) with pg_restore.

.DESCRIPTION
  Uses the user/host/port/password from DATABASE_URL in backend/.env (never printed; the
  password reaches pg_restore only via PGPASSWORD for the child process).

  Safety:
   - Restoring over an existing database drops and recreates its objects (--clean). For the
     database named in DATABASE_URL this needs -Force.
   - -CreateDb creates an empty target database first (the role needs CREATEDB); use it to
     restore into a throwaway database for a restore drill.
   - -ListOnly only reads the file's table of contents (pg_restore --list): a quick check
     that a dump is readable, without touching any database.

.PARAMETER File
  The .dump file. Default: the newest backups/sonder-*.dump.

.PARAMETER TargetDb
  Database to restore into. Default: the database in DATABASE_URL.

.EXAMPLE
  # Check a dump is readable
  powershell -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -ListOnly

.EXAMPLE
  # Restore drill into a new database
  powershell -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -TargetDb sonder_restore_check -CreateDb

.EXAMPLE
  # Real restore over the configured database (stop the API first)
  powershell -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -File backups/sonder-sonder-20261213-020000.dump -Force
#>
param(
  [string]$File,
  [string]$TargetDb,
  [switch]$CreateDb,
  [switch]$ListOnly,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot '_db-common.ps1')

if (-not $File) {
  $latest = Get-ChildItem (Join-Path $root 'backups') -Filter 'sonder-*.dump' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $latest) { throw 'No backups/sonder-*.dump found. Pass -File or run scripts/backup-db.ps1 first.' }
  $File = $latest.FullName
}
if (-not (Test-Path $File)) { throw "Backup file not found: $File" }
$File = (Resolve-Path $File).Path
$pgRestore = Find-PgTool 'pg_restore'

if ($ListOnly) {
  $toc = & $pgRestore --list $File
  if ($LASTEXITCODE -ne 0) { throw "pg_restore could not read $File" }
  $tables = @($toc | Where-Object { $_ -match ' TABLE DATA ' }).Count
  Write-Host "Readable custom-format dump: $File" -ForegroundColor Green
  Write-Host "  $(@($toc | Where-Object { $_ -and $_ -notmatch '^;' }).Count) entries, $tables with table data."
  ($toc | Where-Object { $_ -match '^; (Archive created|dbname|Dumped from)' }) | ForEach-Object { Write-Host "  $_" }
  return
}

$db = Get-SonderDbConfig (Join-Path $root 'backend/.env')
if (-not $TargetDb) { $TargetDb = $db.Database }
if ($TargetDb -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw "Unsafe database name: $TargetDb" }
if ($TargetDb -eq $db.Database -and -not $Force) {
  throw "Restoring over '$TargetDb' (the DATABASE_URL database) replaces its data. Stop the API and re-run with -Force, or use -TargetDb <new_db> -CreateDb for a drill."
}

if ($CreateDb) {
  $psql = Find-PgTool 'psql'
  Write-Host "Creating database '$TargetDb' ..."
  Invoke-PgTool $psql @('-h', $db.Host, '-p', $db.Port, '-U', $db.User, '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-q', '-c', "CREATE DATABASE `"$TargetDb`"") $db
}

Write-Host "Restoring $File into '$TargetDb' ..."
$restoreArgs = @('-h', $db.Host, '-p', $db.Port, '-U', $db.User, '-d', $TargetDb,
  '--no-owner', '--no-privileges', '--exit-on-error')
if (-not $CreateDb) { $restoreArgs += @('--clean', '--if-exists') }
Invoke-PgTool $pgRestore ($restoreArgs + @($File)) $db
Write-Host "Restore finished into '$TargetDb'." -ForegroundColor Green
