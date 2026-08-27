#Requires -RunAsAdministrator
$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Node = (Get-Command node -ErrorAction Stop).Source
$Logs = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $Logs | Out-Null

function TaskSettings {
  $s = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -DontStopOnIdleEnd `
    -StartWhenAvailable `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew
  try { $s.ExecutionTimeLimit = [TimeSpan]::Zero } catch { $s.ExecutionTimeLimit = "PT0S" }
  $s.Priority = 4
  return $s
}

function Install-AppTask {
  $name = "PGExplorer"
  $wrapper = Join-Path $PSScriptRoot "run-pgexplorer.cmd"
  @"
@echo off
cd /d "$Root"
if not exist logs mkdir logs
"$Node" server\index.js >> logs\pgexplorer.log 2>&1
"@ | Set-Content -Path $wrapper -Encoding ASCII
  $action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$wrapper`"" -WorkingDirectory $Root
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings (TaskSettings) -Principal $principal -Force | Out-Null
  try { Start-ScheduledTask -TaskName $name } catch { Write-Warning $_ }
  Write-Host "Installed scheduled task '$name' (node $Node, cwd $Root, port from config — usually 3000)"
}

function Find-Ollama {
  $cmd = Get-Command ollama -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $guesses = @(
    "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe",
    "$env:ProgramFiles\Ollama\ollama.exe",
    "${env:ProgramFiles(x86)}\Ollama\ollama.exe"
  )
  foreach ($g in $guesses) { if (Test-Path $g) { return $g } }
  return $null
}

function Install-Ollama {
  $existing = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "ollama" }
  if ($existing) {
    foreach ($svc in $existing) {
      Set-Service -Name $svc.Name -StartupType Automatic
      sc.exe failure $svc.Name reset= 0 actions= restart/5000/restart/5000/restart/5000 | Out-Null
      if ($svc.Status -ne "Running") { Start-Service -Name $svc.Name }
      Write-Host "Ollama Windows service '$($svc.Name)' set to Automatic with restart-on-failure"
    }
    return
  }

  $exe = Find-Ollama
  if (-not $exe) {
    Write-Warning "ollama.exe not found. Install Ollama, then re-run this script."
    return
  }

  $name = "PGExplorer-Ollama"
  $action = New-ScheduledTaskAction -Execute $exe -Argument "serve"
  $inUserProfile = $exe -match "[\\/]Users[\\/]"
  if ($inUserProfile) {
    $triggers = @(
      (New-ScheduledTaskTrigger -AtStartup),
      (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME)
    )
    $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest
  } else {
    $triggers = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  }
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings (TaskSettings) -Principal $principal -Force | Out-Null
  try { Start-ScheduledTask -TaskName $name } catch { Write-Warning $_ }
  Write-Host "Installed scheduled task '$name' ($exe serve) with restart-on-failure"
}

Write-Host "Repo: $Root"
Write-Host "Stop any manual 'node server/index.js' on port 3000 before this task starts, or the bind will fail."
Install-AppTask
Install-Ollama
Write-Host ""
Write-Host "Done. Status:  npm run windows:status"
Write-Host "Uninstall:    npm run windows:uninstall"
Write-Host "UI:           http://printsmith.copyquik.com:3000"
