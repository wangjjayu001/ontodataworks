param([string]$PythonPath = '')
$ErrorActionPreference = 'Stop'
$httpsRoot = Split-Path -Parent $PSScriptRoot
if(-not $PythonPath){
    $httpsPythonFile=Join-Path $httpsRoot 'local/codex-bridge-python.txt'
    if(Test-Path -LiteralPath $httpsPythonFile){$PythonPath=(Get-Content -Encoding UTF8 -LiteralPath $httpsPythonFile -Raw).Trim()}
    elseif(Test-Path -LiteralPath (Join-Path $httpsRoot '.venv/Scripts/python.exe')){$PythonPath=Join-Path $httpsRoot '.venv/Scripts/python.exe'}
    else{$PythonPath='python'}
}
& $PythonPath (Join-Path $PSScriptRoot 'prepare_https.py')
if($LASTEXITCODE -ne 0){throw 'Local HTTPS certificate preparation failed. Install backend/requirements.txt in the selected Python environment.'}
$httpsCertificate=New-Object System.Security.Cryptography.X509Certificates.X509Certificate2((Join-Path $httpsRoot 'local/tls/root-ca.crt'))
$httpsStore=New-Object System.Security.Cryptography.X509Certificates.X509Store('Root','CurrentUser')
try {
    $httpsStore.Open('ReadWrite')
    if(-not $httpsStore.Certificates.Find('FindByThumbprint',$httpsCertificate.Thumbprint,$false).Count){
        $httpsStore.Add($httpsCertificate)
    }
} finally {$httpsStore.Close();$httpsCertificate.Dispose()}
Write-Output 'Local HTTPS CA trusted for the current Windows user.'
