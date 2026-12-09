$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$manager=Join-Path $root 'Manage-Workbench.ps1'
& $manager -Action Stop