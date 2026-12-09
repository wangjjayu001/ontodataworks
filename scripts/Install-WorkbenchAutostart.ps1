param(
    [string]$TaskName='OntoDataWorks-LocalRuntime',
    [string]$DockerPath='',
    [string]$DesktopPath='',
    [string]$CodexPath='',
    [string]$PythonPath='',
    [string]$NodePath='',
    [switch]$Remove
)
$ErrorActionPreference='Stop'
$autostartRoot=Split-Path -Parent $PSScriptRoot
$autostartEntry=Join-Path $PSScriptRoot 'workbench_autostart.py'
$autostartLegacyEntry=Join-Path $PSScriptRoot 'Invoke-WorkbenchAutostart.ps1'
$autostartExisting=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if($autostartExisting -and $autostartExisting.Actions.Arguments -notlike ('*"'+$autostartEntry+'"*') -and $autostartExisting.Actions.Arguments -notlike ('*"'+$autostartLegacyEntry+'"*')){throw 'Task name belongs to another deployment; choose a distinct TaskName.'}
if($Remove){
    if($autostartExisting){Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false}
    Write-Output 'Automatic startup removed; running services were retained.'
    exit 0
}
if(-not $DockerPath){$DockerPath=$env:ONTODATAWORKS_DOCKER}
if(-not $DockerPath){$DockerPath=(Get-Command docker -ErrorAction Stop).Source}
if(-not $DesktopPath){$DesktopPath=$env:ONTODATAWORKS_DOCKER_DESKTOP}
if(-not $DesktopPath){$DesktopPath=Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $DockerPath))) 'Docker Desktop.exe'}
if(-not $CodexPath){$CodexPath=(Get-Command codex -ErrorAction Stop).Source}
if(-not $PythonPath){
    $pythonFile=Join-Path $autostartRoot 'local/codex-bridge-python.txt'
    if(Test-Path -LiteralPath $pythonFile){$PythonPath=(Get-Content -Encoding UTF8 -LiteralPath $pythonFile -Raw).Trim()}
    else{$PythonPath=(Get-Command python -ErrorAction Stop).Source}
}
if(-not $NodePath){$NodeCommand=Get-Command node -ErrorAction SilentlyContinue;if($NodeCommand){$NodePath=$NodeCommand.Source}}
$publicDomainEnabled=Test-Path -LiteralPath (Join-Path $autostartRoot 'local/public-domain.enabled')
$publicDomainProvider='localtunnel'
$publicDomainFile=Join-Path $autostartRoot 'local/public-domain.json'
if(Test-Path -LiteralPath $publicDomainFile){$publicDomainProvider=(Get-Content -Encoding UTF8 -LiteralPath $publicDomainFile -Raw|ConvertFrom-Json).provider}
if($publicDomainEnabled -and $publicDomainProvider -eq 'localtunnel' -and -not(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'public-tunnel/node_modules/localtunnel/bin/lt.js'))){throw 'Localtunnel is not installed. Run pnpm --dir scripts/public-tunnel install --frozen-lockfile before installing autostart.'}
if($publicDomainEnabled -and $publicDomainProvider -eq 'cloudflare-quick' -and -not(Test-Path -LiteralPath (Join-Path $autostartRoot 'local/bin/cloudflared.exe'))){throw 'Download official cloudflared.exe before enabling the quick tunnel.'}
foreach($autostartExecutable in @($DockerPath,$DesktopPath,$CodexPath)){if(-not(Test-Path -LiteralPath $autostartExecutable)){throw "Executable not found: $autostartExecutable"}}
if(-not(Test-Path -LiteralPath $PythonPath)){throw 'Python 3.12+ executable not found; pass -PythonPath explicitly.'}
if($publicDomainEnabled -and $publicDomainProvider -eq 'localtunnel' -and (-not $NodePath -or -not(Test-Path -LiteralPath $NodePath))){throw 'Node.js executable not found; pass -NodePath explicitly.'}
$pythonVersion=& $PythonPath -c 'import sys;print(sys.version_info >= (3,12))'
if($LASTEXITCODE -ne 0 -or ($pythonVersion -join '').Trim() -ne 'True'){throw 'Selected bridge Python must be 3.12 or newer.'}
$autostartPythonw=Join-Path (Split-Path -Parent $PythonPath) 'pythonw.exe'
if(-not(Test-Path -LiteralPath $autostartPythonw)){throw 'pythonw.exe is required next to the selected Python interpreter for windowless scheduled startup.'}
New-Item -ItemType Directory -Path (Join-Path $autostartRoot 'local') -Force | Out-Null
$PythonPath | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $autostartRoot 'local/codex-bridge-python.txt')
@{DockerPath=$DockerPath;DesktopPath=$DesktopPath;CodexPath=$CodexPath;PythonPath=$PythonPath;NodePath=$NodePath} | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $autostartRoot 'local/windows-runtime.json')
$autostartUser=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$autostartAction=New-ScheduledTaskAction -Execute $autostartPythonw -Argument ('"'+$autostartEntry+'"') -WorkingDirectory $autostartRoot
$autostartTriggers=@((New-ScheduledTaskTrigger -AtLogOn -User $autostartUser),(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)))
$autostartSettings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
$autostartPrincipal=New-ScheduledTaskPrincipal -UserId $autostartUser -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $autostartAction -Trigger $autostartTriggers -Settings $autostartSettings -Principal $autostartPrincipal -Description 'Restore this local Docker workbench and Windows Codex bridge after login or failure; manual Stop pauses recovery.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Output 'Automatic startup installed for the current user: login plus one-minute recovery checks. Windows login is required.'
