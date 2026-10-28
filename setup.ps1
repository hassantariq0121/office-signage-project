<#
  Office Signage - server bootstrap
  ---------------------------------
  Run this ONCE on a freshly-imaged Windows server laptop, as Administrator,
  from inside the project folder. It:
    1. Opens the firewall for port 8080
    2. Stops the laptop from sleeping / hibernating / sleeping on lid-close
    3. Builds and starts the signage container (auto-starts on every boot)
    4. Prints the URLs and the server's LAN IP

  Prerequisites (do these first):
    - Install Docker Desktop (all-users, WSL 2 backend) and make sure it is running
    - Copy this whole project folder onto the laptop
    - Edit docker-compose.yml and set SIGNAGE_PASSWORD

  Usage:
    Right-click PowerShell -> Run as Administrator
    cd "C:\path\to\Screensharing project"
    .\setup.ps1
#>

$ErrorActionPreference = 'Stop'

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

# --- Must run as admin ---
$admin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()
         ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host "Please run this in an ADMIN PowerShell window." -ForegroundColor Red; exit 1 }

# --- 1. Firewall rule for port 8080 (idempotent) ---
Step "Opening firewall for TCP 8080"
if (Get-NetFirewallRule -DisplayName "Office Signage" -ErrorAction SilentlyContinue) {
    Write-Host "   Rule already exists, skipping."
} else {
    New-NetFirewallRule -DisplayName "Office Signage" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow | Out-Null
    Write-Host "   Created."
}

# --- 2. Power settings: never sleep / hibernate / nothing on lid close (on AC) ---
Step "Setting power so the server never sleeps"
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /hibernate off
powercfg -setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg -setactive SCHEME_CURRENT
Write-Host "   Sleep/hibernate disabled, lid-close = do nothing (on AC power)."

# --- 3. Check Docker, then build + start ---
Step "Checking Docker"
try { docker version | Out-Null } catch {
    Write-Host "   Docker isn't responding. Start Docker Desktop and wait for 'Engine running', then re-run." -ForegroundColor Red
    exit 1
}

Step "Building and starting the signage container"
docker compose up -d --build

# --- 4. Report access URLs ---
Step "Done. Access details:"
$ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
       Select-Object -First 1 -ExpandProperty IPv4Address).IPAddress
if (-not $ip) { $ip = "<this-laptop-ip>" }

Write-Host ""
Write-Host "  Admin (HR uploads):  http://$ip`:8080/admin"  -ForegroundColor Green
Write-Host "  Screen (for TVs):    http://$ip`:8080/screen" -ForegroundColor Green
Write-Host ""
Write-Host "  Reminder: get a reserved/static IP from the network team so this address doesn't change." -ForegroundColor Yellow
