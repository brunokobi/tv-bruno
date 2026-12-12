#!/usr/bin/env bash
# Gera o instalador do Windows a partir do WSL (o NSIS precisa rodar no Windows; usa o Node do Windows).
#   npm run desktop:win     ->  Downloads\TV-BK-Setup-<versão>.exe
set -euo pipefail
cd "$(dirname "$0")/.."
npm run bundle
WINUSER=$(cmd.exe /c "echo %USERNAME%" 2>/dev/null | tr -d '\r')
WINDIR="C:\\Users\\$WINUSER\\AppData\\Local\\Temp\\tvbk-build"
LINUXDIR="/mnt/c/Users/$WINUSER/AppData/Local/Temp/tvbk-build"
rm -rf "$LINUXDIR/app" "$LINUXDIR/vendor" && mkdir -p "$LINUXDIR"
cp -r package.json main.cjs preload.cjs app build vendor "$LINUXDIR"/
node -e "const f='$LINUXDIR/package.json',p=require(f);delete p.devDependencies.esbuild;p.scripts={};require('fs').writeFileSync(f,JSON.stringify(p,null,2))"
(cd /mnt/c && cmd.exe /c "cd /d $WINDIR && npm install --no-audit --no-fund && npx electron-builder --win nsis --x64")
VERSION=$(node -p "require('./package.json').version")
cp "$LINUXDIR/release/TV-BK-Setup-$VERSION.exe" "/mnt/c/Users/$WINUSER/Downloads/"
echo "pronto: Downloads\\TV-BK-Setup-$VERSION.exe"
