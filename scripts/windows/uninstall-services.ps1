#Requires -RunAsAdministrator
$ErrorActionPreference = "Continue"

foreach ($name in @("PGExplorer", "PGExplorer-Ollama")) {
  $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if ($task) {
    Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    Write-Host "Removed scheduled task '$name'"
  } else {
    Write-Host "No scheduled task named '$name'"
  }
}

Write-Host "Left any official Ollama Windows service installed (only our scheduled task is removed)."
