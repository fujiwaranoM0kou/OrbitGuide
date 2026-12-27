# Run the native tests in a dedicated folder. Never reuse a real account, token or API key.
param([switch]$FromSource, [switch]$Online, [switch]$CopyGuideIndex, [switch]$TestOverlays, [switch]$TestOCR)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$test=Join-Path (Get-Location) ('build/test-'+[guid]::NewGuid().ToString('n').Substring(0,8))
$smokeRoot=Join-Path $test 'build/smoke'
New-Item -ItemType Directory -Path $smokeRoot -Force | Out-Null
Write-Output $test
$env:ORBIT_TEST_PATH=$smokeRoot
@{keys=@{widgets='Ctrl+Alt+Shift+F3';hudEdit='Ctrl+Alt+Shift+F4';assistant='Ctrl+Alt+Shift+F5';toggle='Ctrl+Alt+Shift+F6';search='Ctrl+Alt+Shift+F7';prev='Ctrl+Alt+Shift+F8';next='Ctrl+Alt+Shift+F9';lock='Ctrl+Alt+Shift+F10'}} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $smokeRoot 'user.json') -Encoding utf8
$opts=@('--self-test')
if($TestOverlays){$opts+='--test-overlays'}
if($TestOCR){$opts+='--test-ocr'}
if($Online){$opts+=@('--online','--guide-preview')}
if($CopyGuideIndex){
@'
from pathlib import Path
import os,sqlite3
from contextlib import closing
name='guide-library.sqlite3'
with closing(sqlite3.connect((Path(os.environ['LOCALAPPDATA'])/'OrbitGuide'/name).as_uri()+'?mode=ro',uri=True))as source,closing(sqlite3.connect(Path(os.environ['ORBIT_TEST_PATH'])/name))as target:
    source.backup(target)
    target.execute("DELETE FROM prefs WHERE k IN ('scheduled','initialDiagnostics')")
    target.commit()
'@ |.venv/Scripts/python.exe -B -
if($LASTEXITCODE){throw 'Copy error'}
$opts+='--weekly-check'
}
if($FromSource) {
$exec=Join-Path (Get-Location) '.venv/Scripts/python.exe'
$opts=@('-X','utf8','-B',(Join-Path (Get-Location) 'backend/app.py'))+$opts
}else{
@'
import hashlib,re,os,zipfile,posixpath
from pathlib import Path
from backend.release_channel import unpack,verified_exe,fingerprint,LIMIT,VERSION
package=Path("release/OrbitGuide-Windows-x64.zip")
dest=Path(os.environ['ORBIT_TEST_PATH']).parents[1]
checksum = hashlib.sha256(package.read_bytes()).hexdigest()
assert checksum==Path("release/SHA256SUMS.txt").read_text('ascii').split()[0].lower()
assert package.stat().st_size < LIMIT
with zipfile.ZipFile(package) as z:
    assert not z.testzip()
    assert all("OrbitGuide/"+item in z.namelist() for item in ["docs/5.0.md","docs/lens.png","docs/ocr-engine.md","docs/objective-sources.md","docs/objective-review.md","docs/ocr-evaluation.md","_internal/src/data/objective-aliases.json","docs/4.0.md","docs/agenda.png","_internal/tools/field-facts.json.gz","_internal/tools/field-sources.json.gz","_internal/src/data/field.json","docs/3.0.md","docs/2.4.md","_internal/dist/hud.html","docs/activity-follow.md","docs/2.3.md","docs/vault.md","docs/manifest-update.md","docs/workshop.md","_internal/tools/enemies.json","tools/assistant.md","_internal/dist/guardian-defs.json.gz"])
    winrt="OrbitGuide/_internal/winrt/"
    assert any(n.startswith(winrt+"_winrt") and n.endswith(".pyd") for n in z.namelist())
    for projection in ("foundation","foundation/collections","globalization","graphics/imaging","media/ocr","storage/streams"):
        assert winrt+"windows/"+projection+"/_table.pywinrt" in z.namelist(),projection
    for name in z.namelist():
        assert not re.search(r"(?i)(\.sqlite3|\.env$|session\.bin$|application\.bin$|guide-services\.bin$|user\.json$|\.db$|\.key$|\.map$|^.*[\\/]backups[\\/])",name),name
        if name.endswith(".md") and not name.startswith("OrbitGuide/_internal/"):
            for link in re.findall(r"\]\(([^)]+)\)", z.read(name).decode("utf8")):
                file=link.split("#",1)[0]
                if file and "://" not in file:
                    entry=posixpath.normpath(posixpath.join(posixpath.dirname(name),file))
                    assert entry in z.namelist(),(name,entry)
                prefix="https://github.com/fujiwaranoM0kou/OrbitGuide/blob/v"+VERSION+"/src/"
                if file.startswith(prefix):
                    assert (Path("src")/file[len(prefix):]).is_file(),file
        if name.endswith((".md",".json",".js",".txt",".html",".css",".py")):
            assert not re.search(rb'(?i)\bsk-[a-zA-Z0-9_-]{25,}',z.read(name)),name
    print("checked",len(z.namelist()),"entries, SHA-256",checksum)
unpack(package, dest)
target=dest/"OrbitGuide"
h=fingerprint(target)
assert h==fingerprint(Path("release")/VERSION/"OrbitGuide")
assert verified_exe({"path":str(target/"OrbitGuide.exe"),"hash":h}).is_file()
print('Version switch verification OK')
'@ | .venv/Scripts/python.exe -X utf8 -B -
if($LASTEXITCODE){throw 'ZIP integrity failed'}
$exec=Join-Path $test 'OrbitGuide/OrbitGuide.exe'
}
$start=Get-Date
$p=Start-Process -FilePath $exec -WorkingDirectory $test -ArgumentList $opts -PassThru -WindowStyle Hidden -RedirectStandardError (Join-Path $test 'stderr.log') -RedirectStandardOutput (Join-Path $test 'stdout.log')
if(-not $p.WaitForExit(240000)){throw "Native tests timed out"}
if ($p.ExitCode -ne 0) {Get-Content (Join-Path $test 'stderr.log') -Tail 10;throw "App exit code $($p.ExitCode)"}
$log=Get-Item -LiteralPath (Join-Path $test 'build/smoke/report.json')
if($log.LastWriteTime -lt $start){throw 'Stale report'}
$report=Get-Content -Raw -LiteralPath $log.FullName|ConvertFrom-Json
$report|Select-Object hudCycles,ocrLanguages,ocrRead,ocrUi,ocrClear,ocrDisabled,tactic,diagram,compact,miniHidden,panelRead,panels,editMode,panelSelect,panelNext,panelHidden,layout,weekly,weeklyAfter,synced,services,health,assistant,tray,backups,scoped,atlas,exception,guideRows,season,manifest,query,queryErrors,article,video|ConvertTo-Json -Depth 5 -Compress
if ($Online -and (!$report.query -or !$report.manifest -or $report.guideRows -lt 1)) {throw 'Live manifest or guide preview failed'}
if ($TestOCR -and (!$report.ocrRead -or !$report.ocrUi -or !$report.ocrClear -or !$report.ocrDisabled)) {throw 'Native local OCR sample not read'}
if ($TestOverlays -and $report.hudCycles[0] -ne 12) {throw 'Repeated HUD test failed'}
if (!$report.tactic) {throw "Encounter role panel failed"}
if ($report.exception -or !$report.assistant -or !$report.health -or !$report.tray -or !$report.backups -or $report.services -ne 4) {throw 'Native checks failed'}
if ($report.panels.Count -ne 4 -or $report.panels -contains $false -or !$report.editMode -or $report.panelSelect -ne "2" -or $report.panelNext -ne "3" -or !$report.panelHidden -or $report.layout[0] -ne 105 -or $report.layout[1] -ne 85 -or !$report.layout[2] -or !$report.miniHidden -or $report.panelRead -ne '遭遇战 03') {throw 'HUD verification failed'}
if (($report.diagram -join ',') -ne 'raid,True,True' -or ($report.compact -join ',') -ne 'compact,True,True,True'){throw 'HUD preset verification failed'}
