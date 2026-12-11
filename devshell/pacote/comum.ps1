# O que instalar.ps1 e desfazer.ps1 usam: achar o Studio, ver se está aberto, hash, pôr um backup de volta.
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

function Stop-With([string]$why) { Write-Host $why -ForegroundColor Red; exit 1 }

function Hash-Of([string]$p) { if (Test-Path -LiteralPath $p -PathType Leaf) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() } else { '' } }

# A pasta do "CadCraft Studio.exe": a dada, os lugares de costume, a lista de programas instalados (só lida), ou perguntando.
function Find-Studio([string]$given) {
  $cands = New-Object System.Collections.ArrayList
  if ($given) { [void]$cands.Add($given) }
  foreach ($p in @("$env:LOCALAPPDATA\CadCraft Studio", "$env:LOCALAPPDATA\Programs\CadCraft Studio", "$env:ProgramFiles\CadCraft Studio", "${env:ProgramFiles(x86)}\CadCraft Studio")) { [void]$cands.Add($p) }
  foreach ($k in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
    Get-ItemProperty $k -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'CadCraft Studio*' } | ForEach-Object {
      if ($_.InstallLocation) { [void]$cands.Add($_.InstallLocation.Trim('"')) }
      if ($_.DisplayIcon) { [void]$cands.Add((Split-Path -Parent ($_.DisplayIcon.Trim('"').Split(',')[0]))) }
      if ($_.UninstallString) { [void]$cands.Add((Split-Path -Parent ($_.UninstallString.Trim('"').Split('"')[0]))) }
    }
  }
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath (Join-Path $c 'CadCraft Studio.exe'))) { Write-Host "CadCraft Studio em $c"; return $c } }
  if ($given) { Stop-With "Não há CadCraft Studio.exe em `"$given`". Nada foi mudado." }
  Add-Type -AssemblyName System.Windows.Forms
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = 'Onde está instalado o CadCraft Studio? (a pasta que tem "CadCraft Studio.exe")'
  if ($dlg.ShowDialog() -eq 'OK' -and (Test-Path -LiteralPath (Join-Path $dlg.SelectedPath 'CadCraft Studio.exe'))) { Write-Host "CadCraft Studio em $($dlg.SelectedPath)"; return $dlg.SelectedPath }
  Stop-With 'Não achei o CadCraft Studio. Rode de novo dando a pasta: instalar.cmd -Studio "C:\...\CadCraft Studio". Nada foi mudado.'
}

function Stop-IfRunning {
  if (Get-Process -Name 'CadCraft Studio' -ErrorAction SilentlyContinue) {
    Stop-With 'O CadCraft Studio está aberto. Feche pelo menu Arquivo > Sair (só fechar a janela deixa o programa rodando) e rode de novo. Nada foi mudado.'
  }
}

# Põe um backup de volta: os arquivos trocados voltam, os acrescentados saem. → texto do que fez
function Restore-Backup([string]$app, [string]$bk) {
  $l = Get-Content (Join-Path $bk 'backup.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($f in @($l.trocados)) { if ($f) { Copy-Item (Join-Path $bk $f) (Join-Path $app $f) -Force } }
  foreach ($f in @($l.novos)) { if ($f) { Remove-Item -LiteralPath (Join-Path $app $f) -Force -ErrorAction SilentlyContinue } }
  return "$(@($l.trocados).Count) arquivos de volta, $(@($l.novos).Count) removidos"
}
