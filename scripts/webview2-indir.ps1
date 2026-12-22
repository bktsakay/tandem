# Microsoft WebView2 SDK'sinin uc dosyasini nuget.org'dan indirir (vendor\webview2).
# Claude Duo penceresi bunlarla, baslik cubugu olmadan acilir. Dosyalar Microsoft
# imzali degilse kullanilmaz; bu durumda uygulama Edge penceresiyle acilmaya devam eder.
$ErrorActionPreference = 'Stop'
$ver = '1.0.4402.50'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'vendor\webview2'
$want = @{
  'lib/net462/Microsoft.Web.WebView2.Core.dll' = 'Microsoft.Web.WebView2.Core.dll'
  'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll'
  'runtimes/win-x64/native/WebView2Loader.dll' = 'WebView2Loader.dll'
}
if (-not ($want.Values | Where-Object { -not (Test-Path (Join-Path $dest $_)) })) { Write-Host 'WebView2 dosyalari zaten var.'; exit 0 }
New-Item -ItemType Directory -Force $dest | Out-Null
$tmp = Join-Path $env:TEMP ("webview2-$ver.zip")
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$ver/microsoft.web.webview2.$ver.nupkg" -OutFile $tmp
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($tmp)
try {
  foreach ($k in $want.Keys) {
    $e = $zip.Entries | Where-Object { $_.FullName -eq $k }
    if (-not $e) { throw "Pakette bulunamadi: $k" }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $dest $want[$k]), $true)
  }
} finally { $zip.Dispose(); Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
foreach ($f in $want.Values) {
  $sig = Get-AuthenticodeSignature (Join-Path $dest $f)
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
    Remove-Item $dest -Recurse -Force
    throw "Imza dogrulanamadi: $f"
  }
}
Write-Host "WebView2 $ver indirildi ve imzalari dogrulandi."
