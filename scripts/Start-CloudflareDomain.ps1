param([switch]$WaitForPublicHealth)
$ErrorActionPreference='Stop'
$cfRoot=Split-Path -Parent $PSScriptRoot
$cfLocal=Join-Path $cfRoot 'local'
$cfConfig=Get-Content -Encoding UTF8 -LiteralPath (Join-Path $cfLocal 'public-domain.json') -Raw|ConvertFrom-Json
if($cfConfig.provider -ne 'cloudflare' -or $cfConfig.hostname -notmatch '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'){throw 'Invalid Cloudflare public hostname configuration.'}
$cfExe=Join-Path $cfLocal 'bin/cloudflared.exe'
$cfToken=Join-Path $cfLocal 'cloudflare-tunnel.token'
$cfPidFile=Join-Path $cfLocal 'cloudflare-tunnel.pid'
if(-not(Test-Path -LiteralPath $cfExe) -or -not(Test-Path -LiteralPath $cfToken)){throw 'Cloudflared executable or local Tunnel token file is missing.'}
$cfProcess=$null
if(Test-Path -LiteralPath $cfPidFile){
    $cfPid=[int](Get-Content -Encoding UTF8 -LiteralPath $cfPidFile -Raw).Trim()
    $cfProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$cfPid" -ErrorAction SilentlyContinue
    if($cfProcess -and ($cfProcess.ExecutablePath -ne $cfExe -or -not $cfProcess.CommandLine.Contains($cfToken))){throw 'Saved PID identifies a different process; refusing to reuse it.'}
}
if(-not $cfProcess){
    if(Get-NetTCPConnection -LocalPort 20241 -State Listen -ErrorAction SilentlyContinue){throw 'Connector readiness port 20241 is already in use.'}
    $cfArguments='tunnel --no-autoupdate --metrics 127.0.0.1:20241 --loglevel warn run --token-file "'+$cfToken+'"'
    $cfStarted=Start-Process -FilePath $cfExe -ArgumentList $cfArguments -WorkingDirectory $cfRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $cfLocal 'cloudflare-tunnel.stdout.log') -RedirectStandardError (Join-Path $cfLocal 'cloudflare-tunnel.stderr.log')
    $cfStarted.Id|Set-Content -Encoding UTF8 -LiteralPath $cfPidFile
}
if($WaitForPublicHealth){
    $cfReady=$false
    for($cfAttempt=0;$cfAttempt -lt 20;$cfAttempt++){
        try{
            $cfConnection=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:20241/ready' -TimeoutSec 2
            $cfHealth=Invoke-RestMethod -Uri ('https://'+$cfConfig.hostname+'/api/health') -TimeoutSec 5
            if($cfConnection.StatusCode -eq 200 -and $cfHealth.status -eq 'ok'){$cfReady=$true;break}
        }catch{}
        Start-Sleep -Seconds 2
    }
    if(-not $cfReady){throw 'Cloudflare domain is not ready. Check DNS, Tunnel status and the origin TLS configuration.'}
    Write-Output ('Cloudflare public HTTPS ready: https://'+$cfConfig.hostname)
}else{Write-Output ('Cloudflare connector running; verify public access at https://'+$cfConfig.hostname)}
