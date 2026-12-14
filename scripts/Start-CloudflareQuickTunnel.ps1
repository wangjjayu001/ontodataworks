param([switch]$WaitForPublicHealth)
$ErrorActionPreference='Stop'
$quickRoot=Split-Path -Parent $PSScriptRoot
$quickLocal=Join-Path $quickRoot 'local'
$quickConfigFile=Join-Path $quickLocal 'public-domain.json'
$quickEnabled=Join-Path $quickLocal 'public-domain.enabled'
if(-not(Test-Path -LiteralPath $quickEnabled)){New-Item -ItemType File -Path $quickEnabled|Out-Null}
$quickExe=Join-Path $quickLocal 'bin/cloudflared.exe'
$quickPidFile=Join-Path $quickLocal 'cloudflare-quick-tunnel.pid'
$quickBaseUrlFile=Join-Path $quickLocal 'public-domain-url.txt'
$quickMetricsPort=20243
if(-not(Test-Path -LiteralPath $quickExe)){throw 'The official Cloudflare connector local/bin/cloudflared.exe is missing.'}
$legacyPidFile=Join-Path $quickLocal 'public-tunnel.pid'
if(Test-Path -LiteralPath $legacyPidFile){
    $legacyPid=0
    [void][int]::TryParse((Get-Content -Encoding UTF8 -LiteralPath $legacyPidFile -Raw).Trim(),[ref]$legacyPid)
    if($legacyPid -gt 0){
        $legacy=Get-CimInstance Win32_Process -Filter "ProcessId=$legacyPid" -ErrorAction SilentlyContinue
        if($legacy -and $legacy.Name -eq 'node.exe' -and $legacy.CommandLine.Contains('localtunnel') -and $legacy.CommandLine.Contains('client.cjs')){Stop-Process -Id $legacyPid;Remove-Item -LiteralPath $legacyPidFile -Force}
    }
}
function Update-QuickOrigin([string]$url){
    $uri=[uri]$url
    if($uri.Scheme -ne 'https' -or $uri.Host -notmatch '^[a-z0-9-]+\.trycloudflare\.com$'){throw 'Cloudflare did not return a valid free quick-tunnel URL.'}
    $envFile=Join-Path $quickRoot '.env'
    $body=[IO.File]::ReadAllText($envFile)
    if($body -match '(?m)^PUBLIC_ORIGIN=https://[^\r\n]+$'){$body=[regex]::Replace($body,'(?m)^PUBLIC_ORIGIN=https://[^\r\n]+$','PUBLIC_ORIGIN='+$url)}else{$body=$body.TrimEnd()+"`nPUBLIC_ORIGIN="+$url+"`n"}
    [IO.File]::WriteAllText($envFile,$body,[Text.UTF8Encoding]::new($false))
    $docker=$env:ONTODATAWORKS_DOCKER
    if(-not $docker -and (Test-Path -LiteralPath (Join-Path $quickLocal 'windows-runtime.json'))){$docker=(Get-Content -Encoding UTF8 (Join-Path $quickLocal 'windows-runtime.json') -Raw|ConvertFrom-Json).DockerPath}
    if(-not $docker){$docker=(Get-Command docker -ErrorAction Stop).Source}
    $compose=@('compose','--project-directory',$quickRoot,'--env-file',$envFile,'-f',(Join-Path $quickRoot 'compose.yml'),'up','-d','--no-deps','--wait','--wait-timeout','90','api')
    & $docker @compose
    if($LASTEXITCODE -ne 0){throw 'The API failed to reload its allowed origin for the new temporary URL.'}
}
function Test-QuickConnector {
    try {
        $reply=Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$quickMetricsPort/ready" -TimeoutSec 2
        return $reply.StatusCode -eq 200
    } catch { return $false }
}
function Test-QuickPublicHealth([string]$url) {
    try {
        $health=Invoke-RestMethod -Uri "$url/api/health" -TimeoutSec 5 -MaximumRedirection 0
        return $health.status -eq 'ok' -and $health.application -eq 'independent-workbench'
    } catch { return $false }
}
$quickPid=0
$quickProcess=$null
if(Test-Path -LiteralPath $quickPidFile){
    [void][int]::TryParse((Get-Content -Encoding UTF8 -LiteralPath $quickPidFile -Raw).Trim(),[ref]$quickPid)
    if($quickPid -gt 0){$quickProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$quickPid" -ErrorAction SilentlyContinue}
    if($quickProcess -and ($quickProcess.ExecutablePath -ne $quickExe -or -not $quickProcess.CommandLine.Contains('--url') -or -not $quickProcess.CommandLine.Contains('127.0.0.1:443'))){throw 'Saved PID identifies a different process; refusing to reuse it.'}
}
if($quickProcess){
    $connected=$false
    for($attempt=0;$attempt -lt 5;$attempt++){
        if(Test-QuickConnector){$connected=$true;break}
        if($attempt -lt 4){Start-Sleep -Seconds 1}
    }
    $rememberedUrl=''
    if(Test-Path -LiteralPath $quickBaseUrlFile){$rememberedUrl=(Get-Content -Encoding UTF8 -LiteralPath $quickBaseUrlFile -Raw).Trim()}
    $publicHealthy=$false
    if($connected -and $rememberedUrl -match '^https://[a-z0-9-]+\.trycloudflare\.com$'){
        for($attempt=0;$attempt -lt 3;$attempt++){
            if(Test-QuickPublicHealth $rememberedUrl){$publicHealthy=$true;break}
            if($attempt -lt 2){Start-Sleep -Seconds 2}
        }
        if(-not $publicHealthy -and -not (Test-QuickPublicHealth 'https://localhost')){
            throw 'Public URL and local API are both unavailable. Restore the local API before restarting the connector.'
        }
    }
    if(-not $publicHealthy){
        # Recheck the process identity before stopping a stale connector.
        $stale=Get-CimInstance Win32_Process -Filter "ProcessId=$quickPid" -ErrorAction SilentlyContinue
        if($stale){
            if($stale.ExecutablePath -ne $quickExe -or -not $stale.CommandLine.Contains('--url') -or -not $stale.CommandLine.Contains('127.0.0.1:443')){throw 'Tunnel PID changed while checking health; no process was stopped.'}
            Stop-Process -Id $quickPid
            Wait-Process -Id $quickPid -Timeout 10 -ErrorAction SilentlyContinue
        }
        Remove-Item -LiteralPath $quickPidFile -Force -ErrorAction SilentlyContinue
        $quickProcess=$null
        Write-Output 'Previous public tunnel expired or disconnected; requesting a new URL.'
    }
}
if($quickProcess){
    if(Test-Path -LiteralPath $quickBaseUrlFile){$quickUrl=(Get-Content -Encoding UTF8 -LiteralPath $quickBaseUrlFile -Raw).Trim()}else{$quickUrl=''}
}else{
    if(Get-NetTCPConnection -LocalPort $quickMetricsPort -State Listen -ErrorAction SilentlyContinue){throw "Cloudflared metrics port $quickMetricsPort is already in use."}
    $cert=Join-Path $quickLocal 'tls/server/localhost.crt'
    $ca=Join-Path $quickLocal 'tls/root-ca.crt'
    if(-not(Test-Path -LiteralPath $cert) -or -not(Test-Path -LiteralPath $ca)){throw 'Local HTTPS CA/certificate is missing.'}
    $stdout=Join-Path $quickLocal 'cloudflare-quick-tunnel.stdout.log'
    $stderr=Join-Path $quickLocal 'cloudflare-quick-tunnel.stderr.log'
    $args=@('tunnel','--no-autoupdate','--metrics',"127.0.0.1:$quickMetricsPort",'--loglevel','info','--url','https://127.0.0.1:443','--origin-server-name','localhost','--origin-ca-pool',$ca)
    $retryDelays=15,30
    $quickUrl=''
    for($attempt=0;$attempt -le $retryDelays.Count;$attempt++){
        $proc=Start-Process -FilePath $quickExe -ArgumentList $args -WorkingDirectory $quickRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
        $proc.Id|Set-Content -Encoding UTF8 -LiteralPath $quickPidFile
        for($n=0;$n -lt 30;$n++){
            foreach($log in @($stdout,$stderr)){
                if(Test-Path -LiteralPath $log){
                    $match=Select-String -LiteralPath $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com'|Select-Object -First 1
                    if($match){$quickUrl=$match.Matches[0].Value;break}
                }
            }
            if($quickUrl -or $proc.HasExited){break}
            Start-Sleep -Seconds 1
        }
        if($quickUrl -and -not $proc.HasExited){break}
        if(-not $proc.HasExited){throw 'Cloudflare quick tunnel did not assign a temporary URL.'}
        Remove-Item -LiteralPath $quickPidFile -Force -ErrorAction SilentlyContinue
        $quickUrl=''
        if(-not (Select-String -LiteralPath $stderr -Pattern 'status 429' -Quiet)){
            throw 'Quick tunnel exited before assigning a URL; inspect cloudflare-quick-tunnel.stderr.log.'
        }
        if($attempt -eq $retryDelays.Count){throw 'Cloudflare Quick Tunnel is rate limited (HTTP 429). Local HTTPS remains available.'}
        Write-Output "Cloudflare Quick Tunnel rate limited; retrying in $($retryDelays[$attempt]) seconds."
        Start-Sleep -Seconds $retryDelays[$attempt]
    }
}
if(-not $quickUrl){throw 'The running quick tunnel has no remembered URL; stop it and let the manager create a new one.'}
Update-QuickOrigin $quickUrl
# Persist the assigned address even if the public readiness probe must be retried.
$quickUrl|Set-Content -Encoding UTF8 -LiteralPath $quickBaseUrlFile
@{provider='cloudflare-quick';url=$quickUrl}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath $quickConfigFile
$ready=$false
$attempts=8
if($WaitForPublicHealth){$attempts=24}
for($i=0;$i -lt $attempts;$i++){
    if((Test-QuickConnector) -and (Test-QuickPublicHealth $quickUrl)){$ready=$true;break}
    if($i -lt ($attempts-1)){Start-Sleep -Seconds 2}
}
if(-not $ready){throw "Public tunnel readiness failed. Retry Start, or use https://localhost on this computer. Assigned URL: $quickUrl"}
$shortcuts=@(Get-ChildItem -LiteralPath $quickRoot -Filter '*OntoDataWorks*.url' -File)
if(-not $shortcuts){$shortcuts=@([pscustomobject]@{FullName=(Join-Path $quickRoot 'Open-OntoDataWorks-Public.url')})}
foreach($shortcut in $shortcuts){
    [IO.File]::WriteAllText($shortcut.FullName,"[InternetShortcut]`r`nURL=$quickUrl`r`n",[Text.UTF8Encoding]::new($false))
}
@{provider='cloudflare-quick';url=$quickUrl;status='verified';updated_at=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath (Join-Path $quickLocal 'public-domain-state.json')
Write-Output "Temporary free public URL: $quickUrl"
