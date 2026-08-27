$ErrorActionPreference = "Continue"

function Show-Task($name) {
  $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $t) {
    Write-Host "$name : not installed"
    return
  }
  $i = $t | Get-ScheduledTaskInfo
  Write-Host "$name : $($t.State)  last=$($i.LastRunTime)  result=$($i.LastTaskResult)  next=$($i.NextRunTime)"
}

Show-Task "PGExplorer"
Show-Task "PGExplorer-Ollama"

Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match "ollama" } | ForEach-Object {
  Write-Host "Service $($_.Name) : $($_.Status) ($($_.StartType))"
}

$listen = Get-NetTCPConnection -LocalPort 3000,11434 -State Listen -ErrorAction SilentlyContinue |
  Select-Object LocalPort, OwningProcess
if ($listen) {
  $listen | ForEach-Object {
    $proc = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    Write-Host "Port $($_.LocalPort) : pid $($_.OwningProcess) $($proc.ProcessName)"
  }
} else {
  Write-Host "Nothing listening on 3000 or 11434"
}
