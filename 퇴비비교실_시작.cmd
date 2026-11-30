@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "COMPOST_HOME=%~dp0"
powershell.exe -NoLogo -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$root=$env:COMPOST_HOME;" ^
  "$name=(-join [char[]](0xD1F4,0xBE44,0xBE44,0xAD50,0xC2E4))+'.exe';" ^
  "$exe=[IO.Path]::Combine($root,$name);" ^
  "$expected='e024e222812eaf04398b2545234472c6678ddaeaff7429d9c07c448497ba0148';" ^
  "function Test-Program([string]$path) { ([IO.File]::Exists($path)) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -eq $expected) };" ^
  "if (-not ([IO.File]::Exists($exe))) {" ^
  "Write-Host 'Preparing CompostField for first use...';" ^
  "$tmp=[IO.Path]::Combine($root,('compost-'+[guid]::NewGuid().ToString('N')+'.tmp'));" ^
  "try {" ^
  "$target=[IO.File]::Open($tmp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);" ^
  "try {" ^
  "foreach ($i in 0..10) {" ^
  "$part=[IO.Path]::Combine($root,'data',('part.{0:000}' -f $i));" ^
  "$inputFile=[IO.File]::OpenRead($part);" ^
  "try { $inputFile.CopyTo($target) } finally { $inputFile.Dispose() };" ^
  "};" ^
  "} finally { $target.Dispose() };" ^
  "if (-not (Test-Program $tmp)) { throw 'Archive verification failed. Extract the full ZIP into a new folder.' };" ^
  "try { [IO.File]::Move($tmp,$exe) } catch [IO.IOException] { if (-not (Test-Program $exe)) { throw } };" ^
  "} finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } };" ^
  "} elseif (-not (Test-Program $exe)) { throw 'The existing program differs from v3.8.2. Extract the ZIP into a new folder.' };" ^
  "Start-Process -FilePath $exe -WorkingDirectory $root;"
if not errorlevel 1 exit /b 0
echo.
echo CompostField could not start. Please read the instructions in the extracted folder.
pause
exit /b 1
