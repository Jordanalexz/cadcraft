# Desfaz a última instalação do pacote Extratech: põe de volta o backup mais novo (backup-extratech-*) da pasta do Studio.
param([string]$Studio = '')
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $aqui 'comum.ps1')

$dir = Find-Studio $Studio
Stop-IfRunning
$bk = Get-ChildItem -LiteralPath $dir -Directory -Filter 'backup-extratech-*' | Where-Object { Test-Path (Join-Path $_.FullName 'backup.json') } | Sort-Object Name | Select-Object -Last 1
if (-not $bk) { Stop-With 'Não há backup do pacote Extratech nesta instalação: nada a desfazer.' }
$feito = Restore-Backup (Join-Path $dir 'app\apps\cadcraft') $bk.FullName
Rename-Item -LiteralPath $bk.FullName ($bk.Name -replace '^backup-extratech-', 'desfeito-extratech-')
Write-Host "Desfeito ($feito), do backup $($bk.Name)." -ForegroundColor Green
