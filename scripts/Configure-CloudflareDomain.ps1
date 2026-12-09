param(
    [Parameter(Mandatory=$true)][string]$Hostname,
    [Parameter(Mandatory=$true)][string]$TokenFile
)
$ErrorActionPreference='Stop'
$cfRoot=Split-Path -Parent $PSScriptRoot
$Hostname=$Hostname.Trim().ToLowerInvariant()
if($Hostname.Length -gt 253 -or $Hostname -notmatch '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'){throw 'Provide only an ASCII hostname, without https://, a port or a path.'}
if(-not(Test-Path -LiteralPath $TokenFile -PathType Leaf)){throw 'Save the Tunnel token in a local file first. Do not paste it into chat or command arguments.'}
$cfLocal=Join-Path $cfRoot 'local'
$cfExe=Join-Path $cfLocal 'bin/cloudflared.exe'
if(-not(Test-Path -LiteralPath $cfExe)){throw 'Download official cloudflared-windows-amd64.exe into local/bin/cloudflared.exe first.'}
$cfSecret=(Get-Content -Encoding UTF8 -LiteralPath $TokenFile -Raw).Trim()
if($cfSecret.Length -lt 20 -or $cfSecret -match '\s'){throw 'The token file must contain only the Tunnel token, not an installation command.'}
$cfRuntime=Get-Content -Encoding UTF8 -LiteralPath (Join-Path $cfLocal 'windows-runtime.json') -Raw|ConvertFrom-Json
$cfBackup=Join-Path $cfRoot ('backups/cloudflare-switch-'+(Get-Date -Format yyyyMMdd-HHmmss))
New-Item -ItemType Directory -Path $cfBackup -Force|Out-Null
foreach($cfFile in @('.env','local/public-domain.json','local/cloudflare-tunnel.token')){
    $cfSource=Join-Path $cfRoot $cfFile
    if(Test-Path -LiteralPath $cfSource){$cfTarget=Join-Path $cfBackup $cfFile;New-Item -ItemType Directory -Path (Split-Path -Parent $cfTarget) -Force|Out-Null;Copy-Item -LiteralPath $cfSource -Destination $cfTarget}
}
& (Join-Path $PSScriptRoot 'Stop-PublicDomain.ps1')
[IO.File]::WriteAllText((Join-Path $cfLocal 'cloudflare-tunnel.token'),$cfSecret,[Text.UTF8Encoding]::new($false))
$cfSecret=$null
@{provider='cloudflare';hostname=$Hostname}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath (Join-Path $cfLocal 'public-domain.json')
$cfEnvPath=Join-Path $cfRoot '.env'
$cfEnv=[IO.File]::ReadAllText($cfEnvPath)
$cfEnv=[regex]::Replace($cfEnv,'(?m)^PUBLIC_ORIGIN=[^\r\n]*\r?\n?','')
[IO.File]::WriteAllText($cfEnvPath,$cfEnv.TrimEnd()+"`nPUBLIC_ORIGIN=https://"+$Hostname+"`n",[Text.UTF8Encoding]::new($false))
New-Item -ItemType File -Path (Join-Path $cfLocal 'public-domain.enabled') -Force|Out-Null
$cfCompose=@('compose','--project-directory',$cfRoot,'--env-file',$cfEnvPath,'-f',(Join-Path $cfRoot 'compose.yml'))
& $cfRuntime.DockerPath @cfCompose up -d --no-build --wait --wait-timeout 180
if($LASTEXITCODE -ne 0){throw 'WorkBench update failed. Restore the previous local configuration from backups if required.'}
& (Join-Path $PSScriptRoot 'Start-PublicDomain.ps1') -WaitForPublicHealth
if($LASTEXITCODE -ne 0){throw 'Cloudflare connector failed. Check the local configuration and logs.'}
