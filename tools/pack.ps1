param([switch]$SideBySide)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$py = '.venv\Scripts\python.exe'
$outputRoot = 'release'
if ($SideBySide) {
    $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid release version' }
    $outputRoot = Join-Path $outputRoot $version
}
$appDir = Join-Path $outputRoot 'OrbitGuide'
npm run build
if ($LASTEXITCODE) { throw "Web build failed" }
node tools\icon.mjs
if ($LASTEXITCODE) { throw "Icon conversion failed" }
& $py -m PyInstaller --noconfirm --paths . --onedir --windowed --name OrbitGuide --icon build\orbit.ico --distpath $outputRoot --workpath build\pack --specpath . --add-data "dist;dist" --add-data "tools/enemies.json;tools" --add-data "src/data/videos.json;src/data" --add-data "src/data/articles.json;src/data" --add-data "src/data/routes.json;src/data" --add-data "src/data/story-en.json;src/data" --collect-all webview --hidden-import=clr --hidden-import=win32timezone --exclude-module tkinter --exclude-module PyQt5 --exclude-module PySide6 backend\app.py
if ($LASTEXITCODE) { throw "PyInstaller failed" }
Copy-Item -LiteralPath 'README.md','BUNGIE.md','public\ASSETS.txt','public\art\sources.txt' -Destination $appDir
Copy-Item -LiteralPath 'tools\atlas.md' -Destination (Join-Path $appDir 'Atlas-notes.md')
New-Item -ItemType Directory -Path (Join-Path $appDir 'tools') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $appDir 'docs') -Force | Out-Null
Get-ChildItem -LiteralPath docs -Filter *.md -File | Copy-Item -Destination (Join-Path $appDir 'docs')
Copy-Item -LiteralPath 'docs\library.png','docs\home.png' -Destination (Join-Path $appDir 'docs')
Copy-Item -LiteralPath 'tools\guardian.md','tools\world.md','tools\career.md','tools\atlas.md','tools\wishlist.md','tools\routes.md','tools\discovery.md','tools\assistant.md' -Destination (Join-Path $appDir 'tools')
& $py tools\notices.py $appDir
if ($LASTEXITCODE) { throw "Notices failed" }
Compress-Archive -LiteralPath $appDir -DestinationPath 'release\OrbitGuide-Windows-x64.zip' -CompressionLevel Optimal -Force
Get-FileHash -Algorithm SHA256 -LiteralPath 'release\OrbitGuide-Windows-x64.zip' | ForEach-Object {"$($_.Hash)  OrbitGuide-Windows-x64.zip"} | Set-Content -LiteralPath 'release\SHA256SUMS.txt' -Encoding ascii
