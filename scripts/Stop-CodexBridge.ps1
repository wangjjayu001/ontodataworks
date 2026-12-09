$ErrorActionPreference = 'Stop'
$bridgeRoot = Split-Path -Parent $PSScriptRoot
$bridgePidFile = Join-Path $bridgeRoot 'local/codex-bridge.pid'
if (-not (Test-Path -LiteralPath $bridgePidFile)) {
    Write-Output 'No managed Codex bridge PID exists.'
    exit 0
}
$bridgePid = [int](Get-Content -Encoding UTF8 -LiteralPath $bridgePidFile)
$bridgeProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$bridgePid" -ErrorAction SilentlyContinue
if(-not $bridgeProcess){
    Remove-Item -LiteralPath $bridgePidFile -Force
    Write-Output 'Model bridge is already stopped; stale PID cleared.'
    exit 0
}
if ($bridgeProcess -and $bridgeProcess.CommandLine -like '*codex_bridge.py*' -and $bridgeProcess.CommandLine -notlike '*Stop-CodexBridge*') {
    # A Windows venv launcher can keep the actual listener in a Python child.
    # Stop only matching bridge children of this managed PID, then the launcher.
    $bridgePythonChildren = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$bridgePid" | Where-Object {
        $_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -like '*codex_bridge.py*'
    })
    # Prewarmed app-server children also belong to this managed bridge. Windows
    # does not terminate grandchildren when Stop-Process kills their parent.
    foreach($bridgeOwnerId in @($bridgePid)+@($bridgePythonChildren | ForEach-Object {$_.ProcessId})) {
        Get-CimInstance Win32_Process -Filter "ParentProcessId=$bridgeOwnerId" | Where-Object {
            $_.Name -eq 'codex.exe' -and $_.CommandLine -like '*app-server*--stdio*'
        } | ForEach-Object {Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue}
    }
    $bridgePythonChildren | ForEach-Object {Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue}
    Stop-Process -Id $bridgePid -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $bridgePidFile
    Write-Output 'Codex bridge stopped. Active model requests must be reconciled by the Agent.'
} else {
    throw 'PID no longer identifies the managed Codex bridge; no process was stopped.'
}
