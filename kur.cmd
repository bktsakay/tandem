@echo off
rem Claude Duo kurulumu: bagimliliklari yukler ve masaustu kisayolunu olusturur.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js bulunamadi. Once https://nodejs.org adresinden kur. & pause & exit /b 1)
where claude >nul 2>nul || echo Uyari: claude komutu bulunamadi. Claude Code'u kurmadan uygulama calismaz: https://claude.com/claude-code
echo Bagimliliklar yukleniyor...
call npm install --no-fund --no-audit || (echo npm install basarisiz oldu. & pause & exit /b 1)
echo Pencere bileseni (WebView2) indiriliyor...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\webview2-indir.ps1" || echo Uyari: WebView2 indirilemedi; uygulama Edge penceresiyle acilacak.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kisayol-olustur.ps1" || (pause & exit /b 1)
echo.
echo Kurulum tamam. Masaustundeki "Claude Duo" kisayoluna cift tikla.
pause
