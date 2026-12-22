# Windows'un kendi "Klasor sec" penceresini (Dosya Gezgini gorunumlu) acar ve
# secilen yolu UTF-8 olarak yazar. Iptal edilirse hicbir sey yazmaz.
# .NET'in OpenFileDialog'u, klasor secme secenegi (FOS_PICKFOLDERS) ile kullanilir.
param([string]$Baslik = 'Klasor sec', [string]$Baslangic = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$flags = [System.Reflection.BindingFlags]'Instance,Public,NonPublic'
$asm = [System.Windows.Forms.Form].Assembly
$ofd = [System.Windows.Forms.OpenFileDialog]::new()
$ofd.Title = $Baslik
$ofd.AddExtension = $false
$ofd.CheckFileExists = $false
$ofd.DereferenceLinks = $true
$ofd.Multiselect = $false
if ($Baslangic -and (Test-Path -LiteralPath $Baslangic)) { $ofd.InitialDirectory = $Baslangic }

$iFileDialog = $asm.GetType('System.Windows.Forms.FileDialogNative+IFileDialog')
$vista = [System.Windows.Forms.OpenFileDialog].GetMethod('CreateVistaDialog', $flags).Invoke($ofd, @())
[System.Windows.Forms.OpenFileDialog].GetMethod('OnBeforeVistaDialog', $flags).Invoke($ofd, @($vista)) | Out-Null
$opts = [uint32][System.Windows.Forms.FileDialog].GetMethod('GetOptions', $flags).Invoke($ofd, @())
$pick = [uint32]$asm.GetType('System.Windows.Forms.FileDialogNative+FOS').GetField('FOS_PICKFOLDERS').GetValue($null)
$iFileDialog.GetMethod('SetOptions').Invoke($vista, @([uint32]($opts -bor $pick))) | Out-Null
$evType = $asm.GetType('System.Windows.Forms.FileDialog+VistaDialogEvents')
$events = $evType.GetConstructor($flags, $null, [Type[]]@([System.Windows.Forms.FileDialog]), $null).Invoke([object[]]@($ofd))
$adviseArgs = @($events, [uint32]0)
$iFileDialog.GetMethod('Advise').Invoke($vista, $adviseArgs) | Out-Null

# One getirmek icin gorunmez, en ustte bir sahip pencere.
$owner = [System.Windows.Forms.Form]::new()
$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Opacity = 0
$owner.StartPosition = 'CenterScreen'; $owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Show(); $owner.Activate()
try {
  $hr = $iFileDialog.GetMethod('Show').Invoke($vista, @($owner.Handle))
} finally {
  $iFileDialog.GetMethod('Unadvise').Invoke($vista, @([uint32]$adviseArgs[1])) | Out-Null
  $owner.Close()
}
if ($hr -eq 0 -and $ofd.FileName) { [Console]::Out.Write($ofd.FileName) }
