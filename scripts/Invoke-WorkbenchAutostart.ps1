$ErrorActionPreference='Stop'
$autostartRoot=Split-Path -Parent $PSScriptRoot
$autostartLocal=Join-Path $autostartRoot 'local'
New-Item -ItemType Directory -Path $autostartLocal -Force | Out-Null
$autostartLog=Join-Path $autostartLocal 'autostart.log'
try {
    if((Test-Path -LiteralPath $autostartLog) -and (Get-Item -LiteralPath $autostartLog).Length -gt 1MB){
        Move-Item -LiteralPath $autostartLog -Destination (Join-Path $autostartLocal 'autostart.previous.log') -Force
    }
    # Redirect at the process boundary. Windows PowerShell otherwise treats
    # Docker's ordinary stderr progress messages as terminating error records.
    $autostartShell=Join-Path $PSHOME 'powershell.exe'
    if(-not(Test-Path -LiteralPath $autostartShell)){$autostartShell=Join-Path $PSHOME 'pwsh.exe'}
    $autostartOut=Join-Path $autostartLocal 'autostart.stdout.log'
    $autostartErr=Join-Path $autostartLocal 'autostart.stderr.log'
    $autostartProcess=Start-Process -FilePath $autostartShell -ArgumentList ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+(Join-Path $autostartRoot 'Manage-Workbench.ps1')+'" -Action Start -Automatic') -WorkingDirectory $autostartRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput $autostartOut -RedirectStandardError $autostartErr
    # Wait for management only; Start-Process -Wait also waits for the persistent bridge.
    $autostartProcess.WaitForExit()
    $autostartProcess.Refresh()
    foreach($autostartOutput in @($autostartOut,$autostartErr)){
        $autostartText=Get-Content -Encoding UTF8 -LiteralPath $autostartOutput -Raw
        if($autostartText){$autostartText | Add-Content -Encoding UTF8 -LiteralPath $autostartLog}
    }
    exit $autostartProcess.ExitCode
} catch {
    ('{0:o} Automatic startup failed: {1}' -f (Get-Date),$_.Exception.Message) | Add-Content -Encoding UTF8 -LiteralPath $autostartLog
    exit 1
}
