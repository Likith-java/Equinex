# Launch all three Equinex services. Run from anywhere:
#   powershell -ExecutionPolicy Bypass -File start-all.ps1
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Start-Process powershell -ArgumentList @(
    '-NoExit',
    '-Command',
    "cd '$root\ml-service'; python -m uvicorn api.main:app --host 127.0.0.1 --port 8000"
)

Start-Process powershell -ArgumentList @(
    '-NoExit',
    '-Command',
    "cd '$root\backend'; npm start"
)

Start-Process powershell -ArgumentList @(
    '-NoExit',
    '-Command',
    "cd '$root\frontend'; npm run dev"
)

Write-Host "Starting ML service (:8000), backend (:5000) and frontend (:5173) in three windows."
