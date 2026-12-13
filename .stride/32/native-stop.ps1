param([Parameter(Mandatory=$true)][string]$Root, [Parameter(Mandatory=$true)][string]$BunExe, [int]$DebugPort = 6418)
$ErrorActionPreference = "Stop"
$Root = [System.IO.Path]::GetFullPath($Root)
$pidOwner = (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $DebugPort -State Listen).OwningProcess
$process = Get-CimInstance Win32_Process -Filter "ProcessId=$pidOwner"
if ($process.Name -ne "electron.exe" -or -not $process.CommandLine.Replace("/", "\").Contains("$Root\out\main\")) {
  throw "Debug port does not belong to the requested isolated Electron"
}
# If the service stops while the window is open, the desktop can reconnect by launching another service.
$app = Get-Process -Id $pidOwner
if (-not $app.CloseMainWindow()) { throw "Could not close isolated window; stop its launcher by its own PID" }
if (-not $app.WaitForExit(20000)) { throw "Isolated window did not exit; leaving its service in place" }
if (Test-Path "$Root/desktop/opencode/service-local.json") {
  & $BunExe (Join-Path $PSScriptRoot "native-stop.ts") $Root
  if ($LASTEXITCODE -ne 0) { throw "Could not stop the isolated service" }
}
