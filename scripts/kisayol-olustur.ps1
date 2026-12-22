# Masaustune "Tandem" kisayolu olusturur.
# Kisayol, sunucuyu konsol penceresi gostermeden (conhost --headless) baslatir;
# sunucu da arayuzu Edge'in uygulama penceresinde acar.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Write-Host 'Node.js bulunamadi. Once https://nodejs.org adresinden kur.'; exit 1 }
$name = 'Tandem.lnk'
$desktop = [Environment]::GetFolderPath('Desktop')
# Eski adlarla olusturulmus kisayollar varsa kaldir.
foreach ($oldName in @(('Claude ' + [char]0x130 + 'kili.lnk'), 'Claude Duo.lnk')) {
  $old = Join-Path $desktop $oldName
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
}
$lnk = Join-Path $desktop $name
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($lnk)
$sc.TargetPath = Join-Path $env:WINDIR 'System32\conhost.exe'
$sc.Arguments = '--headless "' + $node + '" "' + (Join-Path $root 'src\server.js') + '"'
$sc.WorkingDirectory = $root
$sc.IconLocation = (Join-Path $root 'build\icon.ico') + ',0'
$sc.Description = 'Claude Code - iki hesap'
$sc.Save()
Write-Host ('Kisayol olusturuldu: ' + $lnk)
