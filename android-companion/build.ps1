param(
    [string]$SdkPath = $env:ANDROID_HOME,
    [string]$JdkHome = $env:JAVA_HOME,
    [string]$OutputDirectory = '',
    [string]$KeystorePath = '',
    [string]$KeyAlias = 'androiddebugkey',
    [switch]$Unsigned
)
$ErrorActionPreference = 'Stop'
if (-not $SdkPath) { $SdkPath = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not $JdkHome) { throw 'JDK 21 yolunu -JdkHome ile belirt veya JAVA_HOME ayarla.' }
if (-not $OutputDirectory) { $OutputDirectory = Join-Path (Split-Path $PSScriptRoot -Parent) 'build\android' }
if (-not $Unsigned -and (-not $KeystorePath -or -not $env:REI_ANDROID_STORE_PASS)) { throw 'Guncelleme imzasi icin mevcut KeystorePath ve REI_ANDROID_STORE_PASS gerekir. CI icin -Unsigned kullan.' }
$androidJar = Join-Path $SdkPath 'platforms\android-36\android.jar'
$tools = Join-Path $SdkPath 'build-tools\36.1.0'
$jdkBin = Join-Path $JdkHome 'bin'
[xml]$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AndroidManifest.xml') -Raw
$version = $manifest.manifest.GetAttribute('versionName','http://schemas.android.com/apk/res/android')
$javaSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'src\com\jagwey\rei\companion\ReiActivity.java') -Raw
if ($javaSource -notmatch ('VERSION\s*=\s*"' + [regex]::Escape($version) + '"')) { throw 'Java ve manifest surumleri eslesmiyor.' }
# Native Android tools may reject Unicode checkout paths; use an ASCII build stage.
$stage = Join-Path $env:TEMP ('rei-android-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage,(Join-Path $stage 'classes'),(Join-Path $stage 'dex'),$OutputDirectory -Force | Out-Null
$source = Join-Path $stage 'source'
Copy-Item -LiteralPath $PSScriptRoot -Destination $source -Recurse
& (Join-Path $tools 'aapt2.exe') compile --dir (Join-Path $source 'res') -o (Join-Path $stage 'resources.zip')
if ($LASTEXITCODE -ne 0) { throw 'Kaynak derleme basarisiz.' }
& (Join-Path $tools 'aapt2.exe') link -I $androidJar --manifest (Join-Path $source 'AndroidManifest.xml') -o (Join-Path $stage 'base.apk') (Join-Path $stage 'resources.zip')
if ($LASTEXITCODE -ne 0) { throw 'Paketleme basarisiz.' }
$javaFiles = Get-ChildItem -LiteralPath (Join-Path $source 'src') -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName
$boot = $androidJar + ';' + (Join-Path $tools 'core-lambda-stubs.jar')
& (Join-Path $jdkBin 'javac.exe') -encoding UTF-8 -source 8 -target 8 -bootclasspath $boot -d (Join-Path $stage 'classes') @javaFiles
if ($LASTEXITCODE -ne 0) { throw 'Java derleme basarisiz.' }
$classes = Get-ChildItem -LiteralPath (Join-Path $stage 'classes') -Recurse -Filter '*.class' | Select-Object -ExpandProperty FullName
& (Join-Path $jdkBin 'java.exe') -cp (Join-Path $tools 'lib\d8.jar') com.android.tools.r8.D8 --min-api 26 --lib $androidJar --output (Join-Path $stage 'dex') @classes
if ($LASTEXITCODE -ne 0) { throw 'DEX derleme basarisiz.' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open((Join-Path $stage 'base.apk'),[System.IO.Compression.ZipArchiveMode]::Update)
try { [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $stage 'dex\classes.dex'),'classes.dex') | Out-Null } finally { $archive.Dispose() }
$aligned = Join-Path $stage 'aligned.apk'
& (Join-Path $tools 'zipalign.exe') -f -p 4 (Join-Path $stage 'base.apk') $aligned
if ($LASTEXITCODE -ne 0) { throw 'APK hizalama basarisiz.' }
if ($Unsigned) { $output = Join-Path $OutputDirectory "REI-Android-$version-unsigned.apk"; Copy-Item -LiteralPath $aligned -Destination $output }
else {
    $output = Join-Path $OutputDirectory "REI-Android-$version.apk"
    & (Join-Path $jdkBin 'java.exe') -jar (Join-Path $tools 'lib\apksigner.jar') sign --ks $KeystorePath --ks-key-alias $KeyAlias --ks-pass env:REI_ANDROID_STORE_PASS --key-pass env:REI_ANDROID_STORE_PASS --out $output $aligned
    if ($LASTEXITCODE -ne 0) { throw 'APK imzalama basarisiz.' }
    & (Join-Path $jdkBin 'java.exe') -jar (Join-Path $tools 'lib\apksigner.jar') verify $output
    if ($LASTEXITCODE -ne 0) { throw 'APK imza dogrulamasi basarisiz.' }
}
Get-Item -LiteralPath $output | Select-Object FullName,Length
