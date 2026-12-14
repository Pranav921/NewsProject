<#
Walkthrough step 2: copy the production database's structure (no data) for checking.

  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rollout\export-production-schema.ps1

It asks for the Session pooler connection string and the database password, both hidden while
you type or paste. Then it runs two read-only jobs inside the Supabase Postgres image that
`npm run stack:start` already downloaded:

  1. a schema-only dump, exactly as `supabase db dump` makes it
     (e2e/supabase/production/schema.sql);
  2. a read-only catalog audit (e2e/supabase/production/catalog.txt): customizations in
     Supabase's own schemas, roles, connections, migration history, and counts for the pending
     migration.

The password reaches Docker only as an environment variable. It is never printed, saved, put on
a command line or kept after the script ends. The output folder is git-ignored.

-Target local runs the same two jobs against the local stack, for comparison. That needs no
password and writes local-schema.sql and local-catalog.txt.
#>
param([ValidateSet('production', 'local')][string]$Target = 'production')

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$queries = Join-Path $repo 'scripts\rollout'
$out = Join-Path $repo 'e2e\supabase\production'
New-Item -ItemType Directory -Force $out | Out-Null
$prefix = ''
if ($Target -eq 'local') { $prefix = 'local-' }
$schemaFile = $prefix + 'schema.sql'
$catalogFile = $prefix + 'catalog.txt'

function ConvertFrom-KickerSecret([Security.SecureString]$value) {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($value)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Invoke-KickerDocker([string[]]$arguments) {
  # Native tools write progress to stderr; in Windows PowerShell that must not stop the script.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & docker @arguments 2>&1 | ForEach-Object { Write-Host "  $_" } }
  finally { $ErrorActionPreference = $previous }
  return $LASTEXITCODE
}

$previous = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
docker info --format '{{.ServerVersion}}' *> $null
$dockerOk = ($LASTEXITCODE -eq 0)
$image = docker images --format '{{.Repository}}:{{.Tag}}' 2>$null | Where-Object { $_ -match '/supabase/postgres:' } | Select-Object -First 1
$ErrorActionPreference = $previous
if (-not $dockerOk) { throw 'Docker is not running. Start Docker Desktop, wait until it says it is running, then run this again.' }
if (-not $image) { throw 'The Supabase Postgres image is missing. Run "npm run stack:start" once, then run this again.' }

$names = 'PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE'
try {
  if ($Target -eq 'local') {
    $env:PGHOST = 'host.docker.internal'; $env:PGPORT = '55422'; $env:PGUSER = 'postgres'
    $env:PGPASSWORD = 'postgres'; $env:PGDATABASE = 'postgres'; $env:PGSSLMODE = 'disable'
  } else {
    Write-Host ''
    Write-Host 'Paste the Session pooler connection string. Leave [YOUR-PASSWORD] in it. Nothing shows while you paste; press Enter.'
    $connection = ConvertFrom-KickerSecret (Read-Host 'Connection string' -AsSecureString)
    $match = [regex]::Match($connection.Trim(), '^postgres(?:ql)?://(?<user>[^:@/]+):(?<pass>.*)@(?<host>[^@:/?#]+):(?<port>\d+)/(?<db>[^/?#]+)(?:\?.*)?$')
    if (-not $match.Success) { throw 'That is not a connection string of the form postgresql://user:[YOUR-PASSWORD]@host:5432/postgres. Nothing was sent.' }
    $hostName = $match.Groups['host'].Value
    if ($hostName -notlike '*.pooler.supabase.com' -or $match.Groups['port'].Value -ne '5432') {
      throw 'Use the Session pooler string (host ending in pooler.supabase.com, port 5432). Nothing was sent.'
    }
    $password = $match.Groups['pass'].Value
    if ($password -eq '[YOUR-PASSWORD]' -or $password -eq '') {
      $password = ConvertFrom-KickerSecret (Read-Host 'Database password (hidden)' -AsSecureString)
    } else {
      $password = [Uri]::UnescapeDataString($password)
    }
    if ($password -eq '') { throw 'No password entered. Nothing was sent.' }
    $env:PGHOST = $hostName; $env:PGPORT = '5432'; $env:PGUSER = $match.Groups['user'].Value
    $env:PGPASSWORD = $password; $env:PGDATABASE = $match.Groups['db'].Value; $env:PGSSLMODE = 'require'
    $password = $null; $connection = $null; $match = $null
  }

  $environment = @(); foreach ($name in $names) { $environment += @('-e', $name) }
  $mounts = @('-v', ($queries + ':/q:ro'), '-v', ($out + ':/out'))

  Write-Host ''
  Write-Host "1/2 Schema-only dump ($Target)..."
  $dump = 'sed ''s/\r$//'' /q/pg-dump-schema.sh > /tmp/dump.sh && bash /tmp/dump.sh > /out/' + $schemaFile
  $code = Invoke-KickerDocker (@('run', '--rm') + $environment + $mounts + @('--entrypoint', 'bash', $image, '-c', $dump))
  if ($code -ne 0) { throw "The dump failed (exit $code). Nothing was changed. If it says the password failed, check it and run this again." }

  Write-Host "2/2 Read-only catalog audit ($Target)..."
  $audit = 'sed ''s/\r$//'' /q/production-catalog-audit.sql > /tmp/audit.sql && psql -X -f /tmp/audit.sql > /out/' + $catalogFile + ' 2>&1'
  $code = Invoke-KickerDocker (@('run', '--rm') + $environment + $mounts + @('--entrypoint', 'bash', $image, '-c', $audit))
  if ($code -ne 0) { throw "The catalog audit failed (exit $code). Nothing was changed." }
}
finally {
  foreach ($name in $names) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
  $password = $null; $connection = $null
}

$schemaPath = Join-Path $out $schemaFile
if (-not (Test-Path $schemaPath) -or (Get-Item $schemaPath).Length -eq 0) { throw 'The dump file is empty. Nothing was changed.' }
if (Select-String -Path $schemaPath -Pattern '^(INSERT|COPY) ' -Quiet) {
  Remove-Item $schemaPath
  throw 'The dump contained data rows, so it was deleted. Tell Claude.'
}
$lines = (Get-Content $schemaPath | Measure-Object -Line).Lines
Write-Host ''
Write-Host "Done: $schemaFile ($lines lines, no data rows) and $catalogFile are in e2e\supabase\production\ (git-ignored)."
if ($Target -eq 'production') { Write-Host 'Now tell Claude: "schema exported".' }
