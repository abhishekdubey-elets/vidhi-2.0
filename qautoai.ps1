# QAutoAI dev CLI shim (PowerShell). Runs `python -m app.cli <args>` from the
# repo root with the backend package importable. Prefers a local virtualenv.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Push-Location $root
$env:PYTHONPATH = "$root\backend;$env:PYTHONPATH"

$pythonBin = "python"
foreach ($candidate in @("$root\.venv\Scripts\python.exe", "$root\.venv-test\Scripts\python.exe")) {
  if (Test-Path $candidate) { $pythonBin = $candidate; break }
}

try { & $pythonBin -m app.cli @args }
finally { Pop-Location }
