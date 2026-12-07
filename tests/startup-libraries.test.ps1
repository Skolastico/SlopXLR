param([Parameter(Mandatory=$true)][string]$DefaultsBinary)
$ErrorActionPreference='Stop'
$repo=Split-Path $PSScriptRoot
$testRoot=Join-Path ([IO.Path]::GetTempPath()) ('slopxlr-startup-test-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot|Out-Null
try{
 Copy-Item -LiteralPath (Join-Path $repo 'distribution/windows/Start.ps1') -Destination $testRoot
 Copy-Item -LiteralPath $DefaultsBinary -Destination (Join-Path $testRoot 'goxlr-defaults.exe')
 $data=Join-Path $testRoot 'user-data'
 $existing=Join-Path $data 'data/profiles/Default.goxlr'
 New-Item -ItemType Directory -Path (Split-Path $existing) -Force|Out-Null
 Set-Content -LiteralPath $existing -Value 'existing user profile'
 $existingHash=(Get-FileHash -LiteralPath $existing).Hash
 & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $testRoot 'Start.ps1') -PrepareOnly -DataRoot $data
 if($LASTEXITCODE){throw 'Fresh data preparation failed'}
 if((Get-FileHash -LiteralPath $existing).Hash -ne $existingHash){throw 'Default extraction overwrote a user profile'}
 if(@(Get-ChildItem -LiteralPath (Join-Path $data 'data/profiles') -File).Count -lt 2){throw 'Other default profiles were not extracted'}
 foreach($folder in @('profiles','mic-profiles','presets','icons')){
  if(!(Get-ChildItem -LiteralPath (Join-Path $data ('data/'+$folder)) -File)){throw ('Missing defaults: '+$folder)}
 }
 $settings=Join-Path $data 'config/settings.json'
 $hash=(Get-FileHash -LiteralPath $settings).Hash
 $profile=Get-ChildItem -LiteralPath (Join-Path $data 'data/profiles') -File|Select-Object -First 1
 $profileHash=(Get-FileHash -LiteralPath $profile.FullName).Hash
 & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $testRoot 'Start.ps1') -PrepareOnly -DataRoot $data
 if($LASTEXITCODE -or (Get-FileHash -LiteralPath $settings).Hash -ne $hash -or (Get-FileHash -LiteralPath $profile.FullName).Hash -ne $profileHash){throw 'Reopening changed existing data'}
 $imported=Join-Path $testRoot 'imported'
 & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $testRoot 'Start.ps1') -PrepareOnly -DataRoot $imported -ImportFrom $settings
 if($LASTEXITCODE -or (Get-FileHash -LiteralPath $settings).Hash -ne $hash){throw 'Import changed the source'}
 if((Get-FileHash -LiteralPath (Join-Path $imported ('data/profiles/'+$profile.Name))).Hash -ne $profileHash){throw 'Import did not retain the profile'}
 'Fresh libraries, repeated launch and imported profiles passed.'
}finally{
 $resolved=[IO.Path]::GetFullPath($testRoot)
 $temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')+'\'
 if(!$resolved.StartsWith($temp,[StringComparison]::OrdinalIgnoreCase) -or !(Split-Path $resolved -Leaf).StartsWith('slopxlr-startup-test-')){throw 'Unexpected test directory'}
 Remove-Item -LiteralPath $resolved -Recurse -Force
}
