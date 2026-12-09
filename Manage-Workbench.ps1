param(
    [ValidateSet('Initialize','Start','Restart','Stop','Status','Verify','Build')][string]$Action='Status',
    [switch]$WithoutModel,
    [switch]$Automatic
)
$ErrorActionPreference='Stop'
$workbenchLocal=Join-Path $PSScriptRoot 'local'
$workbenchPause=Join-Path $workbenchLocal 'autostart.paused'
$workbenchTlsChecked=Join-Path $workbenchLocal 'https-checked-date.txt'
$workbenchRuntimeFile=Join-Path $workbenchLocal 'windows-runtime.json'
$workbenchRuntime=$null
if(Test-Path -LiteralPath $workbenchRuntimeFile){$workbenchRuntime=Get-Content -Encoding UTF8 -LiteralPath $workbenchRuntimeFile -Raw | ConvertFrom-Json}
$workbenchDocker=$env:ONTODATAWORKS_DOCKER
if(-not $workbenchDocker -and $workbenchRuntime){$workbenchDocker=$workbenchRuntime.DockerPath}
if(-not $workbenchDocker){
    $workbenchCommand=Get-Command docker -ErrorAction SilentlyContinue
    if($workbenchCommand){$workbenchDocker=$workbenchCommand.Source}
}
if(-not $workbenchDocker){$workbenchDocker=Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'}
$workbenchDesktop=$env:ONTODATAWORKS_DOCKER_DESKTOP
if(-not $workbenchDesktop -and $workbenchRuntime){$workbenchDesktop=$workbenchRuntime.DesktopPath}
if(-not $workbenchDesktop){$workbenchDesktop=Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'}
$workbenchArgs=@('compose','--project-directory',$PSScriptRoot,'--env-file',(Join-Path $PSScriptRoot '.env'),'-f',(Join-Path $PSScriptRoot 'compose.yml'))
if (-not(Test-Path -LiteralPath $workbenchDocker)){throw 'Docker CLI not found. Install Docker Desktop or update the configured path.'}
$workbenchHasher=[System.Security.Cryptography.SHA256]::Create()
try{$workbenchLockId=([BitConverter]::ToString($workbenchHasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($PSScriptRoot.ToLowerInvariant())))).Replace('-','').Substring(0,16)}finally{$workbenchHasher.Dispose()}
$workbenchLock=New-Object System.Threading.Mutex($false,"Local\OntoDataWorks-$workbenchLockId")
$workbenchLocked=$false
try {
    try{$workbenchLocked=$workbenchLock.WaitOne(1000)}catch [System.Threading.AbandonedMutexException]{$workbenchLocked=$true}
    if(-not $workbenchLocked){if($Automatic){exit 0};throw 'Another workbench management operation is in progress. Retry after it finishes.'}
    if($Automatic -and (Test-Path -LiteralPath $workbenchPause)){exit 0}
    if(-not $Automatic -and $Action -in @('Start','Restart')){Remove-Item -LiteralPath $workbenchPause -Force -ErrorAction SilentlyContinue}
function Test-WorkbenchModels {
    foreach($workbenchModelService in @('api','worker')){
        & $workbenchDocker @workbenchArgs exec -T $workbenchModelService python -c "from app.model_runtime import list_models; c=list_models(); assert c.get('models'), 'Empty CLI model catalog'; print('CLI models ready:', len(c['models']))"
        if($LASTEXITCODE -ne 0){throw "CLI model readiness failed in $workbenchModelService. The workbench is not fully ready."}
    }
}
function Test-WorkbenchDockerEngine {
    $workbenchPreviousErrorAction=$ErrorActionPreference
    $ErrorActionPreference='Continue'
    try {
        $workbenchEngine=& $workbenchDocker info --format '{{.OSType}}' 2>$null
        return ($LASTEXITCODE -eq 0 -and ($workbenchEngine -join '').Trim() -eq 'linux')
    } catch { return $false }
    finally { $ErrorActionPreference=$workbenchPreviousErrorAction }
}
if ($Action -in @('Initialize','Start','Restart')){
    if($Automatic){
        $workbenchAutoStep='containers'
        try {
            # Read only ASCII service/state/health fields. Full JSON includes
            # Chinese host paths that Windows PowerShell can decode incorrectly.
            $workbenchStates=@(& $workbenchDocker @workbenchArgs ps --all --format '{{.Service}}|{{.State}}|{{.Health}}' 2>$null | ForEach-Object {
                $workbenchFields=$_ -split '\|',3
                if($workbenchFields.Count -eq 3){[pscustomobject]@{Service=$workbenchFields[0];State=$workbenchFields[1];Health=$workbenchFields[2]}}
            })
            $workbenchRunning=@($workbenchStates | Where-Object {$_.State -eq 'running' -and [string]$_.Health -in @('healthy','')})
            $workbenchAutoStep='model'
            $workbenchToken=(Get-Content -Encoding UTF8 -LiteralPath (Join-Path $workbenchLocal 'codex-bridge.token') -Raw).Trim()
            $workbenchModelHealth=Invoke-RestMethod -Uri 'http://127.0.0.1:19191/health' -Headers @{Authorization="Bearer $workbenchToken"} -TimeoutSec 5
            $workbenchAutoStep='https'
            $workbenchApiHealth=Invoke-RestMethod -Uri 'https://localhost/api/health' -TimeoutSec 5
            $workbenchTlsFresh=(Test-Path -LiteralPath $workbenchTlsChecked) -and ((Get-Content -Encoding UTF8 -LiteralPath $workbenchTlsChecked -Raw).Trim() -eq (Get-Date -Format yyyy-MM-dd))
            $workbenchAutoStep='public-domain'
            if($workbenchRunning.Count -eq 5 -and $workbenchModelHealth.status -eq 'ok' -and $workbenchApiHealth.status -eq 'ok' -and $workbenchTlsFresh){
                & (Join-Path $PSScriptRoot 'scripts\Start-PublicDomain.ps1')
                exit 0
            }
            Write-Output ('Automatic readiness requires recovery: services={0}; model={1}; api={2}; tls={3}' -f $workbenchRunning.Count,$workbenchModelHealth.status,$workbenchApiHealth.status,$workbenchTlsFresh)
        }catch {Write-Output ('Automatic readiness failed at {0}: {1}' -f $workbenchAutoStep,$_.Exception.GetType().Name)} # Never log credentials or response content.
    }
    & (Join-Path $PSScriptRoot 'scripts\Initialize-LocalHttps.ps1')
    if($LASTEXITCODE -ne 0){throw 'HTTPS initialization failed.'}
    if (-not (Test-WorkbenchDockerEngine)){
        if(-not(Test-Path -LiteralPath $workbenchDesktop)){throw 'Start Docker Desktop Linux engine or set ONTODATAWORKS_DOCKER_DESKTOP.'}
        $workbenchDesktopProcess=Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {$_.Name -eq 'Docker Desktop.exe' -and $_.ExecutablePath -eq $workbenchDesktop} | Select-Object -First 1
        if(-not $workbenchDesktopProcess){Start-Process -FilePath $workbenchDesktop -WindowStyle Hidden}
        $workbenchReady=$false
        for($workbenchAttempt=0;$workbenchAttempt -lt 90;$workbenchAttempt++){
            if(Test-WorkbenchDockerEngine){$workbenchReady=$true;break}
            Start-Sleep -Seconds 2
        }
        if(-not $workbenchReady){throw 'Docker Linux engine did not become ready.'}
    }
    if($Action -eq 'Initialize'){
        & $workbenchDocker @workbenchArgs build api
        if($LASTEXITCODE -ne 0){throw 'API image build failed.'}
        & $workbenchDocker @workbenchArgs up -d --wait db
        if($LASTEXITCODE -ne 0){throw 'Database readiness failed.'}
        & $workbenchDocker @workbenchArgs run --rm --no-deps api python -m app.bootstrap
        if($LASTEXITCODE -ne 0){throw 'Schema initialization failed; inspect output without deleting the data volume.'}
        Write-Output 'OntoDataWorks database initialized. Start with or without the model runtime.'
        exit 0
    }
    if($Action -eq 'Restart'){
        # Stop dependents before the database; up waits for database/API health.
        & $workbenchDocker @workbenchArgs stop
        if($LASTEXITCODE -ne 0){throw 'Ordered service stop failed.'}
    }
    if(-not $WithoutModel){
        & (Join-Path $PSScriptRoot 'scripts\Start-CodexBridge.ps1') -ReloadConfig:($Action -eq 'Restart')
        if($LASTEXITCODE -ne 0){throw 'Codex bridge startup failed.'}
    }
    & $workbenchDocker @workbenchArgs up -d --wait --wait-timeout 180
    if($LASTEXITCODE -ne 0){throw 'Independent workbench startup failed. Retain volumes and inspect logs.'}
    & $workbenchDocker @workbenchArgs exec -T web nginx -s reload
    if($LASTEXITCODE -ne 0){throw 'HTTPS certificate reload failed.'}
    $workbenchHealth=Invoke-RestMethod -Uri 'https://localhost/api/health' -TimeoutSec 10
    if($workbenchHealth.status -ne 'ok'){throw 'API readiness check failed.'}
    if(-not $WithoutModel){Test-WorkbenchModels}
    & (Join-Path $PSScriptRoot 'scripts\Start-PublicDomain.ps1')
    Set-Content -LiteralPath $workbenchTlsChecked -Value (Get-Date -Format yyyy-MM-dd)
    Write-Output 'OntoDataWorks ready: https://localhost (also https://127.0.0.1)'
}elseif($Action -eq 'Stop'){
    New-Item -ItemType Directory -Path $workbenchLocal -Force | Out-Null
    Set-Content -LiteralPath $workbenchPause -Value 'Stopped by user; manual Start or Restart resumes autostart.'
    # Release host-side resources even when Docker has already been closed.
    & (Join-Path $PSScriptRoot 'scripts\Stop-PublicDomain.ps1')
    & (Join-Path $PSScriptRoot 'scripts\Stop-CodexBridge.ps1')
    & $workbenchDocker @workbenchArgs stop
    if($LASTEXITCODE -ne 0){throw 'Stop failed.'}
}elseif($Action -eq 'Status'){
    & $workbenchDocker @workbenchArgs ps --all
    exit $LASTEXITCODE
}elseif($Action -eq 'Build'){
    & $workbenchDocker @workbenchArgs build api worker pipeline-worker
    if($LASTEXITCODE -ne 0){throw 'API build failed.'}
    Write-Output 'API image built. Build frontend separately before starting.'
}elseif($Action -eq 'Verify'){
    $workbenchHome=Invoke-WebRequest -UseBasicParsing -Uri 'https://localhost/' -TimeoutSec 10
    $workbenchHealth=Invoke-RestMethod -Uri 'https://localhost/api/health' -TimeoutSec 10
    if($workbenchHome.StatusCode -ne 200 -or $workbenchHealth.status -ne 'ok'){throw 'Basic readiness failed.'}
    if(-not $WithoutModel){Test-WorkbenchModels}
    Write-Output 'Selected frontend/API/database/model readiness checks passed; full feature acceptance is separate.'
}
}finally{if($workbenchLocked){$workbenchLock.ReleaseMutex()};$workbenchLock.Dispose()}
