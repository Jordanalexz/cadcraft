# Instala as mudanças da Extratech num CadCraft Studio já instalado (a versão oficial, a mesma deste pacote).
# Uso: instalar.cmd   (ou: powershell -ExecutionPolicy Bypass -File instalar.ps1 [-Studio "pasta do CadCraft Studio.exe"])
# Antes de mudar qualquer coisa: confere a pasta, a versão e se o Studio está fechado. Guarda o que vai trocar em
# <pasta do Studio>\backup-extratech-<data>; desfazer.cmd põe o último backup de volta. Não mexe no registro do Windows.
param([string]$Studio = '')
$ErrorActionPreference = 'Stop'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $aqui 'comum.ps1')

$m = Get-Content (Join-Path $aqui 'manifesto.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host "Pacote Extratech para o CadCraft Studio $($m.versao) ($($m.gerado), $($m.commit))"
$dir = Find-Studio $Studio
Stop-IfRunning
$app = Join-Path $dir 'app\apps\cadcraft'
if (-not (Test-Path (Join-Path $app ('assets\apps\cadcraft\' + $m.pasta)))) {
  Stop-With "Este CadCraft Studio não tem a versão $($m.versao) do CadCraft (pasta $($m.pasta)). Instale o CadCraft Studio $($m.versao) oficial e rode de novo. Nada foi mudado."
}
$pagina = Hash-Of (Join-Path $app 'index.html')
if ($pagina -ne $m.pagina_original -and $pagina -ne $m.pagina_nova) {
  Stop-With "A página do CadCraft desta instalação não é a da versão $($m.versao) oficial (nem a deste pacote). Instale o CadCraft Studio $($m.versao) oficial e rode de novo. Nada foi mudado."
}
$fazer = @($m.arquivos | Where-Object { (Hash-Of (Join-Path $app $_.caminho)) -ne $_.sha256 })
if ($fazer.Count -eq 0) { Write-Host 'Já está instalado: nada a fazer.' -ForegroundColor Green; exit 0 }

# o backup, depois a troca; uma falha no meio põe o backup de volta
$bk = Join-Path $dir ('backup-extratech-' + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
$trocados = @(); $novos = @()
foreach ($f in $fazer) {
  $alvo = Join-Path $app $f.caminho
  if (Test-Path $alvo) { $d = Join-Path $bk $f.caminho; New-Item -ItemType Directory -Force (Split-Path -Parent $d) | Out-Null; Copy-Item $alvo $d -Force; $trocados += $f.caminho }
  else { $novos += $f.caminho }
}
New-Item -ItemType Directory -Force $bk | Out-Null
@{ formato = 'cadcraft-extratech-backup'; versao = $m.versao; quando = (Get-Date).ToString('s'); trocados = $trocados; novos = $novos } | ConvertTo-Json | Set-Content (Join-Path $bk 'backup.json') -Encoding UTF8
try {
  foreach ($f in $fazer) {
    $alvo = Join-Path $app $f.caminho
    New-Item -ItemType Directory -Force (Split-Path -Parent $alvo) | Out-Null
    Copy-Item (Join-Path $aqui ('arquivos\' + $f.caminho)) $alvo -Force
  }
  $errados = @($m.arquivos | Where-Object { (Hash-Of (Join-Path $app $_.caminho)) -ne $_.sha256 })
  if ($errados.Count) { throw "$($errados.Count) arquivos não chegaram certos ($($errados[0].caminho))" }
} catch {
  Restore-Backup $app $bk
  Stop-With "A instalação falhou ($($_.Exception.Message)). O backup foi posto de volta: o Studio está como antes. O Studio está fechado?"
}
Write-Host "Instalado: $($trocados.Count) arquivos trocados, $($novos.Count) acrescentados." -ForegroundColor Green
Write-Host "Backup: $bk"
Write-Host 'Para desfazer: desfazer.cmd'
