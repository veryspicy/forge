<#
.SYNOPSIS
Stop the Forge local dev stack gracefully: application layer first, PostgreSQL last.

.DESCRIPTION
On rootless Podman / WSL2, killing PostgreSQL instead of stopping it leaves the data
directory in an unclean state and the next start replays WAL:

  database system was not properly shut down; automatic recovery in progress
  invalid record length at 0/201A778: expected at least 24, got 0
  server process ... was terminated by signal 13: Broken pipe

`podman-compose down` does not guarantee a stop order, so `postgres` can be signalled in
the same batch as its clients. This script stops one service at a time in reverse
dependency order:

  1. backend exits first and runs lifespan shutdown -> engine.dispose(), so no pooled
     connection is left dangling when the process goes away;
  2. postgres stops last with stop_signal=SIGINT from docker/docker-compose.yml, i.e. a
     fast shutdown: disconnect clients, write checkpoint, exit cleanly.

The script then reads the postgres log and warns when no clean shutdown was recorded.

.PARAMETER ComposeFile
Compose file to use. Default: ../docker/docker-compose.yml relative to this script.

.PARAMETER ProjectName
Compose project name. Default: docker. Must match the name used to bring the stack up,
otherwise the two invocations address different containers.

.PARAMETER KeepInfra
Stop only the application layer (gateway, admin, portal-web, ai-service, backend) and
leave rocketmq / minio / redis / postgres running.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts/dev-down.ps1

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts/dev-down.ps1 -KeepInfra
#>
[CmdletBinding()]
param(
    [string]$ComposeFile,
    [string]$ProjectName = 'docker',
    [switch]$KeepInfra
)

$ErrorActionPreference = 'Stop'

# $PSScriptRoot is empty while param defaults are evaluated under `powershell -File`,
# so the default path is resolved after binding instead of inside the param block.
if (-not $ComposeFile) {
    $ComposeFile = Join-Path $PSScriptRoot '..\docker\docker-compose.yml'
}
$ComposeFile = (Resolve-Path $ComposeFile).Path


# Reverse dependency order. Clients before servers, postgres absolutely last.
$appServices = @('gateway', 'admin', 'portal-web', 'ai-service', 'backend')
$infraServices = @('rocketmq-broker', 'rocketmq-namesrv', 'minio', 'redis', 'postgres')
$services = if ($KeepInfra) { $appServices } else { $appServices + $infraServices }

# Per-service shutdown timeout. podman-compose 1.6.0 does not translate
# stop_grace_period from the compose file into `podman stop --time`, so the timeout has to
# be passed explicitly here; otherwise every service stops with podman's default of 10s.
$stopTimeout = @{
    'rocketmq-broker'  = 120   # flush commitlog / consumequeue
    'rocketmq-namesrv' = 30
    'postgres'         = 120   # finish checkpoint before shutdown
}

foreach ($svc in $services) {
    $timeout = if ($stopTimeout.ContainsKey($svc)) { $stopTimeout[$svc] } else { 30 }
    Write-Output "[dev-down] stopping $svc (timeout ${timeout}s)"
    & podman-compose --project-name $ProjectName -f $ComposeFile stop -t $timeout $svc
    if ($LASTEXITCODE -ne 0) {
        throw "[dev-down] podman-compose stop $svc failed with exit code $LASTEXITCODE"
    }
}

if ($KeepInfra) {
    Write-Output '[dev-down] done, infra services left running'
    return
}

# Self-check: RocketMQ must exit via the forwarded SIGTERM (0 or 143). An exit code of 137
# means the JVM never saw the signal and the container was SIGKILLed after the timeout --
# broker may then lose the commitlog tail. The containers rely on `init: true` in the
# compose file to relay signals to the sh -> sh -> java chain.
foreach ($pair in @(@('rocketmq-broker', 'forge-broker'), @('rocketmq-namesrv', 'forge-namesrv'))) {
    $code = (& podman inspect --format '{{.State.ExitCode}}' $pair[1] | Out-String).Trim()
    if ($code -eq '137') {
        Write-Warning "[dev-down] $($pair[0]) exit code 137 (SIGKILL): init/signal forwarding is not working"
    }
    elseif ($code -ne '0' -and $code -ne '143') {
        Write-Warning "[dev-down] $($pair[0]) exit code $code, expected 0 or 143"
    }
    else {
        Write-Output "[dev-down] $($pair[0]) stopped gracefully (exit $code)"
    }
}

# Self-check: a clean shutdown ends with an explicit "database system is shut down"
# and a zero exit code. Anything else means the container was signalled to death and the
# next start will replay WAL. The exit code is the reliable signal here: podman writes
# container logs to stderr, which PowerShell surfaces on the console instead of the
# variable, so log parsing alone gives false negatives.
# Native stderr becomes a terminating error under ErrorActionPreference=Stop, so the
# check runs with Continue and restores the caller's preference afterwards.
$prevPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$log = (podman logs --tail 60 forge-postgres) 2>&1 | Out-String
$exitCode = (& podman inspect --format '{{.State.ExitCode}}' forge-postgres | Out-String).Trim()
$ErrorActionPreference = $prevPreference
$clean = ($log -match 'database system is shut down') -and ($exitCode -eq '0')


if ($clean) {
    Write-Output '[dev-down] postgres shut down cleanly'
}
else {
    Write-Warning "[dev-down] postgres exit code $exitCode with no clean shutdown in log, next start will run crash recovery"
}
