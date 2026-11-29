param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$taskIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$taskAcl = Get-Acl -LiteralPath $taskRoot
$taskOwner = $taskAcl.GetOwner([Security.Principal.SecurityIdentifier])
if ($taskOwner.Value -ne $taskIdentity.User.Value) { throw 'Only the current workspace owner may run this repair.' }
# Root-only ACE. Preserve inheritance and every existing principal; no recursive
# permission reset, no grant to Everyone, and no Desktop sandbox policy changes.
# Windows requires both access rights to apply the sandbox's integrity label.
$taskRights = [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
$taskRule = [Security.AccessControl.FileSystemAccessRule]::new(
  $taskIdentity.User, $taskRights,
  [Security.AccessControl.InheritanceFlags]::None,
  [Security.AccessControl.PropagationFlags]::None,
  [Security.AccessControl.AccessControlType]::Allow)
if (-not $Apply) {
  Write-Output "Proposed repair: $taskRoot"
  Write-Output "Principal: $($taskIdentity.Name); ChangePermissions and TakeOwnership on this directory only."
  Write-Output 'No permissions changed.'
  exit 0
}
$taskBackupDir = Join-Path $taskRoot 'data\desktop'
New-Item -ItemType Directory -Path $taskBackupDir -Force | Out-Null
$taskBackup = Join-Path $taskBackupDir ('workspace-acl-before-' + [Guid]::NewGuid().ToString('N') + '.json')
@{ path=$taskRoot; sddl=$taskAcl.Sddl; owner=$taskOwner.Value } | ConvertTo-Json | Set-Content -LiteralPath $taskBackup -Encoding utf8
$taskAcl.AddAccessRule($taskRule)
Set-Acl -LiteralPath $taskRoot -AclObject $taskAcl
Write-Output "Applied root-only owner grant. Backup: $taskBackup"
