param([switch]$WithoutModel)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$manager=Join-Path $root 'Manage-Workbench.ps1'
if($WithoutModel){& $manager -Action Start -WithoutModel}
else{& $manager -Action Start}
