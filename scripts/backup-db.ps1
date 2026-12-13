<#
.SYNOPSIS
  Backs up the Sonder database (DATABASE_URL in backend/.env) with pg_dump.

.DESCRIPTION
  Writes a custom-format dump (pg_dump -Fc: compressed, restorable with pg_restore,
  table by table) to backups/sonder-<db>-<yyyyMMdd-HHmmss>.dump at the Project root.
  The connection string is never printed; the password reaches pg_dump only through the
  PGPASSWORD environment variable of the child process. backups/ is git-ignored.

  Schedule it nightly with Windows Task Scheduler (docs/08 §6), e.g.:
    schtasks /Create /SC DAILY /ST 02:00 /TN "Sonder DB backup" /TR "powershell -ExecutionPolicy Bypass -File \"<Project>\scripts\backup-db.ps1\" -Keep 14"

.PARAMETER OutDir
  Folder for the dump (default: <Project>/backups).

.PARAMETER Keep
  If > 0, keep only the newest N dumps of this database in OutDir and delete older ones.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/backup-db.ps1
#>
param(
  [string]$OutDir,
  [int]$Keep = 0
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot '_db-common.ps1')

$db = Get-SonderDbConfig (Join-Path $root 'backend/.env')
if (-not $OutDir) { $OutDir = Join-Path $root 'backups' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path $OutDir "sonder-$($db.Database)-$stamp.dump"
$pgDump = Find-PgTool 'pg_dump'

Write-Host "Backing up database '$($db.Database)' on $($db.Host):$($db.Port) ..."
Invoke-PgTool $pgDump @(
  '-h', $db.Host, '-p', $db.Port, '-U', $db.User, '-d', $db.Database,
  '--format=custom', '--no-owner', '--no-privileges', '--file', $file
) $db

$size = (Get-Item $file).Length
Write-Host ("Backup written: {0} ({1:N0} KB)" -f $file, ($size / 1KB)) -ForegroundColor Green

if ($Keep -gt 0) {
  Get-ChildItem $OutDir -Filter "sonder-$($db.Database)-*.dump" |
    Sort-Object Name -Descending | Select-Object -Skip $Keep |
    ForEach-Object { Remove-Item $_.FullName; Write-Host "Removed old backup $($_.Name)" }
}
