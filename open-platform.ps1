param(
    [ValidateRange(1,65535)][int]$Port = 4190,
    [switch]$NoBrowser,
    [switch]$Foreground
)
$ErrorActionPreference = 'Stop'
$projectDir = $PSScriptRoot
$url = "http://127.0.0.1:$Port"

function Test-MicromouseWorld {
    try {
        $info = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
        return $info.engine -eq 'python-live' -and $info.edition -eq 'delta-world'
    } catch { return $false }
}

function Get-MicromousePython {
    $simEnvironment = Join-Path $projectDir '..\.venv-micromouse-sitl\Scripts\python.exe'
    if (Test-Path -LiteralPath $simEnvironment -PathType Leaf) {
        try {
            & $simEnvironment -B -c 'import serial, sys; sys.exit(sys.version_info < (3, 10))' 2>$null
            if ($LASTEXITCODE -eq 0) { return (Resolve-Path -LiteralPath $simEnvironment).Path }
        } catch {}
    }
    # A registered py.exe can be present even when it cannot find an interpreter.
    $commands = Get-Command -Name 'py.exe','python.exe','python3.exe' -CommandType Application -ErrorAction SilentlyContinue
    $candidates = @($commands | Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\python*.exe' } | ForEach-Object { $_.Source })
    foreach ($base in @($env:LOCALAPPDATA, "$env:USERPROFILE\AppData\Local", $env:ProgramFiles)) {
        $folder = if ($base -eq $env:ProgramFiles) { $base } else { "$base\Programs\Python" }
        $candidates += @(Get-ChildItem -LiteralPath $folder -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending | ForEach-Object { Join-Path $_.FullName 'python.exe' })
    }
    foreach ($exe in ($candidates | Select-Object -Unique)) {
        if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { continue }
        $selector = @()
        if ([IO.Path]::GetFileName($exe) -eq 'py.exe') { $selector = @('-3') }
        try {
            $path = & $exe @selector -B -c 'import sys; print(sys.executable) if sys.version_info >= (3, 10) else sys.exit(1)' 2>$null
            if ($LASTEXITCODE -eq 0 -and $path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
        } catch { continue }
    }
    throw 'Python 3.10+ is required. Install Python and enable Add Python to PATH.'
}

try {
    if (-not $Foreground -and -not $PSBoundParameters.ContainsKey('Port')) {
        $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        if ($listeners.Port -contains $Port -and -not (Test-MicromouseWorld)) {
            foreach ($candidate in 4191..4200) {
                $Port = $candidate
                $url = "http://127.0.0.1:$Port"
                if ($listeners.Port -notcontains $Port -or (Test-MicromouseWorld)) { break }
            }
        }
    }
    if ($Foreground -or -not (Test-MicromouseWorld)) {
        $exe = Get-MicromousePython
        $arguments = @('-B', 'launch.py', '--port', $Port)
        if ($Foreground) {
            Set-Location -LiteralPath $projectDir
            & $exe @arguments
            exit $LASTEXITCODE
        }
        # Start an independent server process, not a session background job.
        $process = Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $projectDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectDir "platform-$Port.log") -RedirectStandardError (Join-Path $projectDir "platform-$Port-error.log") -PassThru
        $ready = $false
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 400
            if (Test-MicromouseWorld) { $ready = $true; break }
            if ($process.HasExited) { break }
        }
        if (-not $ready) { throw "Cannot start Delta World on port $Port. See platform-$Port-error.log or retry with another -Port." }
    }
    if (-not $NoBrowser) { Start-Process "$url/index.html" }
    Write-Host "Micromouse Delta World: $url/index.html"
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    Write-Host "Project: $projectDir"
    if (-not ($NoBrowser -or $Foreground)) { Read-Host 'Press Enter to close' }
    exit 1
}
