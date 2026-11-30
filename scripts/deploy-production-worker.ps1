<#
.SYNOPSIS
  Deploy Apex production Worker from clean main with native bookings closed.
.DESCRIPTION
  Requires production Cloudflare DATABASE_URL secret.
  Checks clean and up-to-date main, runs tests and Worker dry-run, and requires
  explicit typed confirmation. Verifies remote closed gates and full production
  smoke before and after deployment. The retired legacy endpoint stays closed.
#>
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$wrangler=Join-Path $root 'node_modules\.bin\wrangler.cmd'
$url='https://apex-kennels-api.muaz-shafiq18.workers.dev'

function Assert-ApexClosedDeployment {
  $rawDeployments=@(& $wrangler deployments list --config wrangler.jsonc --json)
  if ($LASTEXITCODE -ne 0) {throw 'Cannot inspect deployed Worker versions.'}
  try {
    $deployments=@(($rawDeployments | Out-String | ConvertFrom-Json))
    $latest=$deployments | Sort-Object created_on | Select-Object -Last 1
    $active=@($latest.versions | Where-Object {$_.percentage -gt 0})
    if ($active.Count -eq 0) {throw 'No active version'}
  } catch {throw 'Unexpected deployment inventory; refusing to guess gate state.'}
  foreach ($version in $active) {
    $rawVersion=@(& $wrangler versions view $version.version_id --config wrangler.jsonc --json)
    if ($LASTEXITCODE -ne 0) {throw 'Cannot inspect active Worker bindings.'}
    try {
      $details=$rawVersion | Out-String | ConvertFrom-Json
      $bindings=@($details.resources.bindings)
      if ($details.id -cne $version.version_id -or $bindings.Count -eq 0 -or
          @($bindings | Where-Object {$_.name -eq 'DATABASE_URL'}).Count -ne 1 -or
          @($bindings | Where-Object {$_.name -eq 'ASSETS'}).Count -ne 1) {throw 'Incomplete binding identity'}
      foreach ($gate in @('APEX_PUBLIC_BOOKING_ENABLED','APEX_INVOICE_APPROVAL_ENABLED',
          'APEX_INVOICE_ISSUANCE_ENABLED','APEX_INVOICE_WHATSAPP_ENABLED','WHATSAPP_ALERTS_ENABLED')) {
        $gateEntries=@($bindings | Where-Object {$_.name -ceq $gate})
        if ($gateEntries.Count -gt 1 -or ($gateEntries.Count -eq 1 -and
            ($gateEntries[0].type -cne 'plain_text' -or $gateEntries[0].text -cne 'false'))) {
          throw 'Activation gate is enabled or cannot be verified disabled'
        }
      }
    } catch {throw 'Cannot establish disabled activation gates on every active version; stop and inspect privately.'}
  }
  Write-Host 'Remote activation gates are absent/false on every active version.'
}

function Assert-ApexProductionSmoke {
  $previousOrigin=[Environment]::GetEnvironmentVariable('APEX_WORKER_ORIGIN','Process')
  try {
    $env:APEX_WORKER_ORIGIN=$url
    & node scripts/check-production.mjs
    if ($LASTEXITCODE -ne 0) {throw 'Production smoke failed; keep gates closed and investigate. No automatic rollback or credential change.'}
  } finally {
    if ($null -eq $previousOrigin) {Remove-Item Env:APEX_WORKER_ORIGIN -ErrorAction SilentlyContinue}
    else {$env:APEX_WORKER_ORIGIN=$previousOrigin}
  }
}

Push-Location -LiteralPath $root
try {
  if (-not (Test-Path -LiteralPath $wrangler)) {
    throw 'Wrangler missing; stop Apex dev servers and run npm.cmd ci.'
  }
  $branch=(& git branch --show-current).Trim()
  if ($LASTEXITCODE -ne 0 -or $branch -cne 'main') {
    throw 'Refusing production deployment outside main.'
  }
  & git fetch origin main --quiet
  if ($LASTEXITCODE -ne 0) {throw 'Cannot verify remote main.'}
  $head=(& git rev-parse HEAD).Trim()
  $remote=(& git rev-parse origin/main).Trim()
  if ($head -cne $remote) {throw 'Local main differs from remote; run git pull --ff-only first.'}
  $dirty=@(& git status --porcelain)
  if ($dirty.Count -ne 0) {throw 'Working tree has uncommitted changes; refusing production deploy.'}
  $sourceConfig=Get-Content -LiteralPath (Join-Path $root 'wrangler.jsonc') -Raw | ConvertFrom-Json
  if ($sourceConfig.vars.APEX_PUBLIC_BOOKING_ENABLED -cne 'false') {
    throw 'This closed-gate deploy requires source config with public booking explicitly false.'
  }

  Write-Host 'Running Node typecheck, tests, and Worker dry-run before deployment...' -ForegroundColor Cyan
  & npm.cmd run cf:check
  if ($LASTEXITCODE -ne 0) {throw 'Worker verification failed.'}

  $raw=@(& $wrangler secret list --config wrangler.jsonc)
  if ($LASTEXITCODE -ne 0) {throw 'Could not inspect production Cloudflare secret names.'}
  try { $secretNames=@(($raw | Out-String | ConvertFrom-Json) | ForEach-Object {$_.name}) }
  catch {throw 'Unexpected Wrangler secret-list output; abort rather than guessing.'}
  if ($secretNames -notcontains 'DATABASE_URL') {
    throw 'Production Worker DATABASE_URL secret missing. Do not supply development connection string.'
  }
  Assert-ApexClosedDeployment
  Assert-ApexProductionSmoke
  $ack=Read-Host 'Type DEPLOY-APEX-PRODUCTION to deploy Worker code with native bookings closed'
  if ($ack -cne 'DEPLOY-APEX-PRODUCTION') {throw 'Deployment cancelled.'}
  & $wrangler deploy --config wrangler.jsonc
  if ($LASTEXITCODE -ne 0) {throw 'Production Worker deployment failed.'}
  Assert-ApexClosedDeployment
  Assert-ApexProductionSmoke
  Write-Host 'Production Worker deployed. Closed-gate checks and the retired intake check passed.' -ForegroundColor Green
}
finally {Pop-Location}
