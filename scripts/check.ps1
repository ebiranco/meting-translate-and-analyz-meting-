# Full local gate: TypeScript, Python lint, backend tests and production build.
#
#   powershell -ExecutionPolicy Bypass -File scripts/check.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/check.ps1 -SkipBuild

param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Missing .venv. Run: powershell -ExecutionPolicy Bypass -File scripts/setup.ps1"
}

function Invoke-Step {
    param([string]$Name, [scriptblock]$Action)
    Write-Host "`n== $Name ==" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) {
        throw "$Name failed with exit code $LASTEXITCODE"
    }
}

Invoke-Step "TypeScript" { npm run typecheck }
Invoke-Step "Python lint" { & $python -m ruff check apps/server }
Invoke-Step "Backend tests" { & $python -m pytest apps/server/tests -q }

if (-not $SkipBuild) {
    Invoke-Step "Production build" { npm run build }
}

Write-Host "`nAll checks passed." -ForegroundColor Green
