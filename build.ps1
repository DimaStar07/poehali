# Полная сборка сайта: карта сайта, каталог для ИИ, статические страницы.
# Запуск: powershell -ExecutionPolicy Bypass -File build.ps1 [-SkipPrerender]
# Нужен локальный сервер с красивыми адресами на 8713 (serve-pretty.ps1).

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  $portable = Join-Path $env:LOCALAPPDATA 'Temp\opencode\node-v22.14.0-win-x64\node.exe'
  if (Test-Path $portable) { $node = @{ Source = $portable } }
}
if (-not $node) { throw 'Node.js не найден' }

Push-Location $here
try {
  & $node.Source scripts/build-sitemap.mjs
  & $node.Source scripts/build-llms.mjs

  if ($args -notcontains '-SkipPrerender') {
    $up = $false
    try {
      $r = Invoke-WebRequest 'http://localhost:8713/' -UseBasicParsing -TimeoutSec 4
      $up = $r.StatusCode -eq 200
    } catch { $up = $false }
    if (-not $up) {
      Write-Host 'Нет сервера на 8713, поднимаю serve-pretty.ps1' -ForegroundColor Yellow
      $srv = Join-Path $env:LOCALAPPDATA 'Temp\opencode\serve-pretty.ps1'
      if (-not (Test-Path $srv)) { throw "Нет $srv" }
      Start-Process powershell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $srv -WindowStyle Hidden
      Start-Sleep -Seconds 3
    }
    & $node.Source scripts/prerender.mjs http://localhost:8713 https://dimastar07.github.io/poehali
    if ($LASTEXITCODE -ne 0) { throw 'Предрендер не прошёл' }
  }

  Write-Host ''
  Write-Host 'Готово. Публикация:' -ForegroundColor Cyan
  Write-Host '  $env:GH_TOKEN = (Get-Content ..\..\secrets\github.json | ConvertFrom-Json).token'
  Write-Host '  node scripts/deploy-github.mjs DimaStar07/poehali build'
  Write-Host '  node scripts/indexnow.mjs'
} finally {
  Pop-Location
}
