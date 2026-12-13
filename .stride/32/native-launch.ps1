param([Parameter(Mandatory=$true)][string]$Root, [Parameter(Mandatory=$true)][string]$BunExe, [int]$DebugPort = 6418, [int]$PagePort = 6419)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$Root = [System.IO.Path]::GetFullPath($Root)
if (Test-Path $Root) { throw "Use a new, nonexistent test root: $Root" }
if (($DebugPort -ge 4370 -and $DebugPort -le 4399) -or ($DebugPort -ge 6200 -and $DebugPort -le 6299) -or
    ($PagePort -ge 4370 -and $PagePort -le 4399) -or ($PagePort -ge 6200 -and $PagePort -le 6299) -or $DebugPort -eq $PagePort) { throw "Invalid reserved ports" }
foreach ($port in @($DebugPort, $PagePort)) {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
  try { $listener.Start() } finally { $listener.Stop() }
}
New-Item -ItemType Directory -Path $Root, "$Root/roaming", "$Root/local", "$Root/project", "$Root/desktop", "$Root/resources" -Force | Out-Null
Copy-Item (Join-Path $repo "packages/desktop/resources/icons") "$Root/resources/icons" -Recurse
Set-Content -Encoding utf8 "$Root/desktop/opencode.settings" '{"firstLaunchOnboardingComplete":true}'
Set-Content -Encoding utf8 "$Root/project/example.txt" "Isolated example project; no user data."
Get-ChildItem Env: | Where-Object { $_.Name -match '^(OPENCODE_|ELECTRON_|XDG_)|TOKEN|PASSWORD|SECRET|API_KEY|PROXY' } | ForEach-Object { Remove-Item "Env:$($_.Name)" }
$env:HOME = $Root
$env:USERPROFILE = $Root
$env:APPDATA = "$Root/roaming"
$env:LOCALAPPDATA = "$Root/local"
$env:TEMP = "$Root"
$env:TMP = "$Root"
$env:XDG_DATA_HOME = "$Root/data"
$env:XDG_CONFIG_HOME = "$Root/config"
$env:XDG_CACHE_HOME = "$Root/cache"
$env:XDG_STATE_HOME = "$Root/state"
$env:OPENCODE_DESKTOP_TEST_ROOT = $Root
$env:OPENCODE_DESKTOP_ISOLATED_SERVER = "1"
$env:OPENCODE_DESKTOP_SERVER_CHANNEL = "local"
$env:OPENCODE_DESKTOP_CLI_DEV = Join-Path $repo "packages/cli"
$env:OPENCODE_DESKTOP_REMOTE_DEBUGGING_PORT = "$DebugPort"
$env:OPENCODE_CHANNEL = "local"
$env:OPENCODE_VERSION = "2.4.9-local-native32"
$env:OPENCODE_DISABLE_CHANNEL_DB = "0"
$env:ELECTRON_ENTRY = "$Root/out/main/index.js"
$env:NATIVE32_PAGE_PORT = "$PagePort"
$env:PATH = "$(Split-Path $BunExe);$env:PATH"
Set-Location (Join-Path $repo "packages/desktop")
& $BunExe (Join-Path $PSScriptRoot "native-run.ts") "$Root" "$DebugPort" "$PagePort"
