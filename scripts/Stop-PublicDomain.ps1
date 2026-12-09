$ErrorActionPreference='Stop'
$domainRoot=Split-Path -Parent $PSScriptRoot
# Older diagnostics could have started an additional quick tunnel. Close only
# connectors from this deployment executable and this local HTTPS origin.
$diagnosticExe=Join-Path $domainRoot 'local/bin/cloudflared.exe'
Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object {
    $_.ExecutablePath -eq $diagnosticExe -and $_.CommandLine.Contains('--url https://127.0.0.1:443')
} | ForEach-Object {Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue}
$cloudflarePidFile=Join-Path $domainRoot 'local/cloudflare-tunnel.pid'
if(Test-Path -LiteralPath $cloudflarePidFile){
    $cloudflarePid=[int](Get-Content -Encoding UTF8 -LiteralPath $cloudflarePidFile -Raw).Trim()
    $cloudflareProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$cloudflarePid" -ErrorAction SilentlyContinue
    if($cloudflareProcess){
        $expectedExe=Join-Path $domainRoot 'local/bin/cloudflared.exe'
        $expectedToken=Join-Path $domainRoot 'local/cloudflare-tunnel.token'
        if($cloudflareProcess.ExecutablePath -ne $expectedExe -or -not $cloudflareProcess.CommandLine.Contains($expectedToken)){throw 'PID does not identify this deployment Cloudflare connector; no process was stopped.'}
        Stop-Process -Id $cloudflarePid
    }
    Remove-Item -LiteralPath $cloudflarePidFile -Force
    Write-Output 'Cloudflare public tunnel stopped.'
}
$quickPidFile=Join-Path $domainRoot 'local/cloudflare-quick-tunnel.pid'
if(Test-Path -LiteralPath $quickPidFile){
    $quickPid=[int](Get-Content -Encoding UTF8 -LiteralPath $quickPidFile -Raw).Trim()
    $quickProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$quickPid" -ErrorAction SilentlyContinue
    if($quickProcess){
        $expectedExe=Join-Path $domainRoot 'local/bin/cloudflared.exe'
        if($quickProcess.ExecutablePath -ne $expectedExe -or -not $quickProcess.CommandLine.Contains('--url') -or -not $quickProcess.CommandLine.Contains('127.0.0.1:443')){throw 'PID does not identify this deployment Quick Tunnel; no process was stopped.'}
        Stop-Process -Id $quickPid
    }
    Remove-Item -LiteralPath $quickPidFile -Force
    Write-Output 'Free Cloudflare tunnel stopped.'
}
$domainPidFile=Join-Path $domainRoot 'local/public-tunnel.pid'
if(-not(Test-Path -LiteralPath $domainPidFile)){Write-Output 'No managed public tunnel PID exists.';exit 0}
$domainPidText=(Get-Content -Encoding UTF8 -LiteralPath $domainPidFile -Raw).Trim()
$domainPid=0
if(-not[int]::TryParse($domainPidText,[ref]$domainPid)){throw 'Public tunnel PID file is invalid.'}
$domainProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$domainPid" -ErrorAction SilentlyContinue
if(-not $domainProcess){Remove-Item -LiteralPath $domainPidFile -Force;Write-Output 'Stale public tunnel PID cleared.';exit 0}
if($domainProcess.Name -ne 'node.exe' -or (-not $domainProcess.CommandLine.Contains((Join-Path $PSScriptRoot 'public-tunnel/client.cjs')) -and -not $domainProcess.CommandLine.Contains((Join-Path $domainRoot 'local/public-tunnel/node_modules/localtunnel/bin/lt.js'))) -or $domainProcess.ExecutablePath -notlike '*node.exe'){
    throw 'PID no longer identifies the managed Localtunnel process; no process was stopped.'
}
Stop-Process -Id $domainPid -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $domainPidFile -Force
Write-Output 'Public tunnel stopped.'
