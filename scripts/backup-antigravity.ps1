param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("backup", "restore")]
    [string]$Action,

    [Parameter(Mandatory = $true)]
    [string]$BackupDir,

    [string]$AntigravityDir = "$env:USERPROFILE\.gemini\antigravity"
)

$ErrorActionPreference = "Stop"

# Safety check: refuse to store raw conversation logs inside a git repository
$resolvedBackup = [System.IO.Path]::GetFullPath($BackupDir)
$checkDir = $resolvedBackup
while ($checkDir -and (Test-Path $checkDir)) {
    if (Test-Path (Join-Path $checkDir ".git")) {
        throw "Refusing to write Antigravity backup inside a git repository ($checkDir). Choose a private folder or USB drive outside GitHub."
    }
    $parent = Split-Path $checkDir -Parent
    if ($parent -eq $checkDir) { break }
    $checkDir = $parent
}

$srcConv = Join-Path $AntigravityDir "conversations"
$srcBrain = Join-Path $AntigravityDir "brain"
$dstConv = Join-Path $resolvedBackup "conversations"
$dstBrain = Join-Path $resolvedBackup "brain"

if ($Action -eq "backup") {
    Write-Host "Backing up Antigravity conversations and brain..." -ForegroundColor Cyan
    Write-Host "Tip: Close Antigravity first so SQLite .db files are not mid-write." -ForegroundColor Yellow

    New-Item -ItemType Directory -Force -Path $dstConv, $dstBrain | Out-Null
    if (Test-Path $srcConv) {
        robocopy $srcConv $dstConv /MIR /R:2 /W:2 /NP | Out-Null
    } else {
        Write-Warning "Source folder not found: $srcConv"
    }
    if (Test-Path $srcBrain) {
        robocopy $srcBrain $dstBrain /MIR /R:2 /W:2 /NP | Out-Null
    } else {
        Write-Warning "Source folder not found: $srcBrain"
    }
    Write-Host "Backup complete -> $resolvedBackup" -ForegroundColor Green
}
else {
    Write-Host "Restoring Antigravity conversations and brain..." -ForegroundColor Cyan
    Write-Host "Make sure Antigravity is CLOSED before restoring." -ForegroundColor Yellow

    New-Item -ItemType Directory -Force -Path $srcConv, $srcBrain | Out-Null
    if (Test-Path $dstConv) {
        robocopy $dstConv $srcConv /E /R:2 /W:2 /NP | Out-Null
    } else {
        throw "Backup conversations folder not found: $dstConv"
    }
    if (Test-Path $dstBrain) {
        robocopy $dstBrain $srcBrain /E /R:2 /W:2 /NP | Out-Null
    } else {
        throw "Backup brain folder not found: $dstBrain"
    }
    Write-Host "Restore complete! Reopen Antigravity to see your conversations." -ForegroundColor Green
}
