# Chamado toda semana pelo Agendador de Tarefas do Windows ("Casas de Oracao - revisao semanal").
# So coleta e compara; nunca faz commit nem publica. Texto sem acento de proposito (PowerShell 5.1).
param([string]$Comando = "data:weekly")

$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root ".cache\weekly"
New-Item -ItemType Directory -Force $logDir | Out-Null
Set-Location -LiteralPath $root
cmd /c "npm.cmd run $Comando > .cache\weekly\agendada.log 2>&1"
$code = $LASTEXITCODE

if ($code -eq 0) {
  $text = "A revisao semanal terminou. Abra o Claude Code no projeto e digite /revisao-semanal para conferir e publicar."
  $icon = 64
} else {
  $text = "A revisao semanal parou ou pede conferencia. Nada foi publicado. Abra o Claude Code no projeto e digite /revisao-semanal."
  $icon = 48
}
# Fecha sozinho depois de 12 horas.
(New-Object -ComObject WScript.Shell).Popup($text, 43200, "Casas de Oracao", $icon) | Out-Null
exit $code
