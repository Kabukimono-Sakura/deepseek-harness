param([string]$OutputPath)
$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
$compilerPath = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compilerPath)) { throw 'Windows .NET Framework compiler is required.' }
if (-not $OutputPath) { $OutputPath = Join-Path $projectDirectory 'Deepseek Harness.exe' }
$source = Join-Path $projectDirectory 'src\panel'
$files = @(Get-ChildItem -LiteralPath $source -Filter '*.cs' -File | ForEach-Object FullName)
& $compilerPath /nologo /target:winexe /optimize+ /platform:anycpu /codepage:65001 "/out:$OutputPath" "/win32manifest:$(Join-Path $source 'app.manifest')" "/win32icon:$(Join-Path $source 'panel.ico')" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Core.dll $files
if ($LASTEXITCODE -ne 0) { throw 'Panel compilation failed.' }
Write-Output "Built: $OutputPath"
