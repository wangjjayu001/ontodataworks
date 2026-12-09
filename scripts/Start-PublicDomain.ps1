param([switch]$WaitForPublicHealth)
$ErrorActionPreference='Stop'
$tunnelRoot=Split-Path -Parent $PSScriptRoot
$tunnelLocal=Join-Path $tunnelRoot 'local'
if(-not(Test-Path -LiteralPath (Join-Path $tunnelLocal 'public-domain.enabled'))){Write-Output 'Public domain is disabled for this deployment.';exit 0}
$providerFile=Join-Path $tunnelLocal 'public-domain.json'
if(Test-Path -LiteralPath $providerFile){
    $provider=Get-Content -Encoding UTF8 -LiteralPath $providerFile -Raw|ConvertFrom-Json
    if($provider.provider -eq 'cloudflare-quick'){
        & (Join-Path $PSScriptRoot 'Start-CloudflareQuickTunnel.ps1') -WaitForPublicHealth:$WaitForPublicHealth
        if(-not $?){throw 'Free Cloudflare quick tunnel startup failed.'}
        exit 0
    }
    if($provider.provider -eq 'cloudflare'){
        & (Join-Path $PSScriptRoot 'Start-CloudflareDomain.ps1') -WaitForPublicHealth:$WaitForPublicHealth
        if(-not $?){throw 'Cloudflare public domain startup failed.'}
        exit 0
    }
    throw 'Unsupported public domain provider in local/public-domain.json.'
}
$tunnelPidFile=Join-Path $tunnelLocal 'public-tunnel.pid'
$tunnelEntry=Join-Path $PSScriptRoot 'public-tunnel/client.cjs'
$tunnelUrl='https://ontodataworks.loca.lt'
if(-not(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'public-tunnel/node_modules/localtunnel/bin/lt.js'))){throw 'Localtunnel is not installed. Run pnpm --dir scripts/public-tunnel install --frozen-lockfile.'}
$tunnelRuntimeFile=Join-Path $tunnelLocal 'windows-runtime.json'
$tunnelRuntime=$null
if(Test-Path -LiteralPath $tunnelRuntimeFile){$tunnelRuntime=Get-Content -Encoding UTF8 -LiteralPath $tunnelRuntimeFile -Raw|ConvertFrom-Json}
$tunnelNode=$null
if($tunnelRuntime){$tunnelNode=$tunnelRuntime.NodePath}
if(-not $tunnelNode){$tunnelCommand=Get-Command node -ErrorAction SilentlyContinue;if($tunnelCommand){$tunnelNode=$tunnelCommand.Source}}
if(-not $tunnelNode -or -not(Test-Path -LiteralPath $tunnelNode)){throw 'Node.js executable is unavailable. Reinstall the public-domain startup task with NodePath.'}
if(Test-Path -LiteralPath $tunnelPidFile){
    $tunnelPidText=(Get-Content -Encoding UTF8 -LiteralPath $tunnelPidFile -Raw).Trim()
    $tunnelPid=0
    if([int]::TryParse($tunnelPidText,[ref]$tunnelPid)){
        $tunnelProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$tunnelPid" -ErrorAction SilentlyContinue
        if($tunnelProcess -and $tunnelProcess.Name -eq 'node.exe' -and $tunnelProcess.CommandLine.Contains($tunnelEntry)){
            if($WaitForPublicHealth){
                for($attempt=0;$attempt -lt 30;$attempt++){
                    try{$reply=Invoke-RestMethod -Uri "$tunnelUrl/api/health" -TimeoutSec 5;if($reply.status -eq 'ok'){Write-Output "Public domain ready: $tunnelUrl";exit 0}}catch{}
                    if(-not(Get-Process -Id $tunnelPid -ErrorAction SilentlyContinue)){break}
                    Start-Sleep -Seconds 2
                }
                throw 'Public tunnel is running but its HTTPS health endpoint is not ready. Inspect local/public-tunnel.stderr.log.'
            }
            Write-Output "Public tunnel already running: $tunnelUrl"
            exit 0
        }
    }
}
New-Item -ItemType Directory -Path $tunnelLocal -Force|Out-Null
$tunnelCert=Join-Path $tunnelLocal 'tls/server/localhost.crt'
$tunnelKey=Join-Path $tunnelLocal 'tls/server/localhost.key'
$tunnelCa=Join-Path $tunnelLocal 'tls/root-ca.crt'
foreach($file in @($tunnelCert,$tunnelKey,$tunnelCa)){if(-not(Test-Path -LiteralPath $file)){throw "Local HTTPS certificate file is missing: $file"}}
$tunnelArguments=@(('"'+$tunnelEntry+'"'),('"'+$tunnelRoot+'"'))
$tunnelProcess=Start-Process -FilePath $tunnelNode -ArgumentList $tunnelArguments -WorkingDirectory $tunnelRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $tunnelLocal 'public-tunnel.stdout.log') -RedirectStandardError (Join-Path $tunnelLocal 'public-tunnel.stderr.log')
$tunnelProcess.Id|Set-Content -Encoding UTF8 -LiteralPath $tunnelPidFile
if($WaitForPublicHealth){
    for($attempt=0;$attempt -lt 45;$attempt++){
        if(-not(Get-Process -Id $tunnelProcess.Id -ErrorAction SilentlyContinue)){throw 'Public tunnel exited during startup; inspect local/public-tunnel.stderr.log.'}
        try{$reply=Invoke-RestMethod -Uri "$tunnelUrl/api/health" -TimeoutSec 5;if($reply.status -eq 'ok'){Write-Output "Public domain ready: $tunnelUrl";exit 0}}catch{}
        Start-Sleep -Seconds 2
    }
    throw 'Public tunnel did not reach the application. Inspect local/public-tunnel.stdout.log and public-tunnel.stderr.log.'
}
Write-Output "Public tunnel launched: $tunnelUrl"
