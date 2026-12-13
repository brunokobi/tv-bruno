#!/usr/bin/env bash
# Gera o instalador do Windows a partir do WSL (o NSIS precisa rodar no Windows; usa o Node do Windows).
#   npm run desktop:win                    ->  Downloads\TV-BK-Setup-<versão>.exe
#   VARIANT=estaveis npm run desktop:win   ->  Downloads\TV-BK-Estaveis-Setup-<versão>.exe (desktop/variants/estaveis)
set -euo pipefail
cd "$(dirname "$0")/.."
npm run bundle
WINUSER=$(cmd.exe /c "echo %USERNAME%" 2>/dev/null | tr -d '\r')
WINDIR="C:\\Users\\$WINUSER\\AppData\\Local\\Temp\\tvbk-build"
LINUXDIR="/mnt/c/Users/$WINUSER/AppData/Local/Temp/tvbk-build"
rm -rf "$LINUXDIR/app" "$LINUXDIR/vendor" && mkdir -p "$LINUXDIR"
rm -f "$LINUXDIR/variant.json"
cp -r package.json main.cjs preload.cjs app build vendor "$LINUXDIR"/
ART="TV-BK-Setup"
if [ -n "${VARIANT:-}" ]; then
  VDIR="variants/$VARIANT"
  VNAME=$(node -p "require('./$VDIR/variant.json').name")
  VLIST=$(node -p "require('./$VDIR/variant.json').listFile")
  [ -f "$VDIR/$VLIST" ] || { echo "falta $VDIR/$VLIST"; exit 1; }
  cp "$VDIR/variant.json" "$LINUXDIR/"
  cp "$VDIR/$VLIST" "$LINUXDIR/app/"
  ART="TV-BK-${VARIANT^}-Setup"
fi
VARIANT_JSON="${VARIANT:+$LINUXDIR/variant.json}" ART="$ART" node -e "
const f='$LINUXDIR/package.json', p=require(f);
delete p.devDependencies.esbuild; p.scripts={};
if (process.env.VARIANT_JSON) {
  const v=require(process.env.VARIANT_JSON);
  p.productName=v.name; p.build.productName=v.name; p.build.appId='tech.brunokobi.tvbk.'+v.id;
  p.build.files.push('variant.json');
  p.build.nsis.artifactName=process.env.ART+'-\${version}.\${ext}'; p.build.nsis.shortcutName=v.name;
}
require('fs').writeFileSync(f,JSON.stringify(p,null,2));"
(cd /mnt/c && cmd.exe /c "cd /d $WINDIR && npm install --no-audit --no-fund && npx electron-builder --win nsis --x64")
VERSION=$(node -p "require('./package.json').version")
cp "$LINUXDIR/release/$ART-$VERSION.exe" "/mnt/c/Users/$WINUSER/Downloads/"
echo "pronto: Downloads\\$ART-$VERSION.exe"
