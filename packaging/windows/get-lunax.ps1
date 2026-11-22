# ============================================================
# Lunax - one-line installer for Windows
#
#   irm https://raw.githubusercontent.com/jagwey/lunax/main/packaging/windows/get-lunax.ps1 | iex
#
# Downloads Lunax-Setup.exe from jagwey/lunax releases, verifies SHA-256
# when a sidecar checksum file is published, and opens the Lunax Setup wizard.
# ASCII only: Windows PowerShell 5.1 reads scripts without BOM as ANSI.
# ============================================================
& {
  $ErrorActionPreference = "Stop"
  $ProgressPreference = "SilentlyContinue"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $base = "https://github.com/jagwey/lunax/releases/download/desktop"
  $url = "$base/Lunax-Setup.exe"
  $shaUrl = "$base/Lunax-Setup.exe.sha256"
  $out = Join-Path $env:TEMP "Lunax-Setup.exe"

  Write-Host ""
  Write-Host "  Lunax: kurulum paketi indiriliyor... (downloading Lunax-Setup.exe)" -ForegroundColor Cyan
  try {
    Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing
  } catch {
    Write-Host "  Indirme basarisiz: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "  Internet baglantinizi veya jagwey/lunax erisiminizi kontrol edip tekrar deneyin." -ForegroundColor Red
    return
  }

  try {
    $expectedRaw = (Invoke-WebRequest -Uri $shaUrl -UseBasicParsing -TimeoutSec 8).Content
    $expected = ($expectedRaw.Trim().Split(" ")[0]).ToLowerInvariant()
    if ($expected -match '^[a-f0-9]{64}$') {
      $actual = (Get-FileHash -Path $out -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($actual -ne $expected) {
        Remove-Item -Path $out -Force -ErrorAction SilentlyContinue
        Write-Host "  HATA: SHA-256 dogrulamasi basarisiz! Dosya guvenlik nedeniyle silindi." -ForegroundColor Red
        return
      }
      Write-Host "  SHA-256 dogrulandi." -ForegroundColor Green
    }
  } catch {
    Write-Host "  Not: .sha256 dogrulama dosyasi bulunamadi, kurulum sihirbazi yine de aciliyor." -ForegroundColor Yellow
  }

  Write-Host "  Lunax Setup sihirbazi aciliyor... (opening Lunax Setup)" -ForegroundColor Green
  Start-Process -FilePath $out
  Write-Host "  Kurulumun kalan adimlari Lunax Setup penceresinde gorunur. Bu pencereyi kapatabilirsiniz." -ForegroundColor Cyan
}
