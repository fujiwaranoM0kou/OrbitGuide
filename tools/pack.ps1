$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$py = '.venv\Scripts\python.exe'
npm run build
if ($LASTEXITCODE) { throw "Web build failed" }
node tools\icon.mjs
if ($LASTEXITCODE) { throw "Icon conversion failed" }
& $py -m PyInstaller --noconfirm --onedir --windowed --name OrbitGuide --icon build\orbit.ico --distpath release --workpath build\pack --specpath . --add-data "dist;dist" --collect-all webview --hidden-import=clr --hidden-import=win32timezone --exclude-module tkinter --exclude-module PyQt5 --exclude-module PySide6 backend\app.py
if ($LASTEXITCODE) { throw "PyInstaller failed" }
Copy-Item -LiteralPath 'README.md','BUNGIE.md','public\ASSETS.txt','public\art\sources.txt' -Destination 'release\OrbitGuide'
Copy-Item -LiteralPath 'tools\atlas.md' -Destination 'release\OrbitGuide\Atlas-notes.md'
New-Item -ItemType Directory -Path 'release\OrbitGuide\tools' -Force | Out-Null
New-Item -ItemType Directory -Path 'release\OrbitGuide\docs' -Force | Out-Null
Copy-Item -LiteralPath 'docs\library.png' -Destination 'release\OrbitGuide\docs'
Copy-Item -LiteralPath 'tools\guardian.md','tools\world.md','tools\career.md','tools\atlas.md' -Destination 'release\OrbitGuide\tools'
& $py tools\notices.py
if ($LASTEXITCODE) { throw "Notices failed" }
Compress-Archive -LiteralPath 'release\OrbitGuide' -DestinationPath 'release\OrbitGuide-Windows-x64.zip' -CompressionLevel Optimal -Force
Get-FileHash -Algorithm SHA256 -LiteralPath 'release\OrbitGuide-Windows-x64.zip' | ForEach-Object {"$($_.Hash)  OrbitGuide-Windows-x64.zip"} | Set-Content -LiteralPath 'release\SHA256SUMS.txt' -Encoding ascii
