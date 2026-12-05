$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$base = Join-Path $env:LOCALAPPDATA 'BolsilloAndroid'
$sdk = Join-Path $base 'sdk'
$jdk = (Get-ChildItem (Join-Path $base 'java') -Directory | Select-Object -First 1).FullName
$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$env:PATH"
$tools = Join-Path $sdk 'build-tools\35.0.0'
$androidJar = Join-Path $sdk 'platforms\android-35\android.jar'
$sign = Join-Path $env:LOCALAPPDATA 'BolsilloSigning'
$keystore = Join-Path $sign 'bolsillo.p12'
$password = Join-Path $sign 'password.dpapi'
if (!(Test-Path $keystore) -or !(Test-Path $password)) { throw 'Falta la clave de firma o su contrasena protegida.' }
[xml]$manifest = Get-Content -Raw (Join-Path $PSScriptRoot 'AndroidManifest.xml')
$version = $manifest.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
if ($version -notmatch '^[0-9A-Za-z._-]+$') { throw 'Version invalida.' }
$outputDir = Join-Path $env:USERPROFILE 'Documents\Bolsillo'
New-Item -ItemType Directory -Force $outputDir | Out-Null
$output = Join-Path $outputDir "bolsillo-$version.apk"
if (Test-Path $output) { throw "El APK ya existe: $output. No se sobrescribira." }
$work = Join-Path (Join-Path $base 'build') ([guid]::NewGuid().ToString())
$classes = Join-Path $work 'classes'
$assets = Join-Path $work 'assets\web'
New-Item -ItemType Directory -Force $classes,$assets | Out-Null
try {
    foreach ($path in @('index.html', 'manifest.webmanifest', 'css\styles.css', 'js\calc.js', 'js\store.js',
        'js\emoji.js', 'js\charts.js', 'js\supabase-transport.js', 'js\shared-auth.js', 'js\shared-sync.js',
        'js\shared-realtime.js', 'js\shared-workspace.js', 'js\shared-commit.js', 'js\app.js',
        'icons\icon-192.png', 'icons\icon-512.png', 'icons\icon-maskable-512.png', 'icons\apple-touch-icon.png')) {
        $dest = Join-Path $assets $path
        New-Item -ItemType Directory -Force (Split-Path -Parent $dest) | Out-Null
        Copy-Item (Join-Path $root $path) $dest
    }
    $unsigned = Join-Path $work 'unsigned.apk'
    & (Join-Path $tools 'aapt.exe') package -f -M (Join-Path $PSScriptRoot 'AndroidManifest.xml') `
        -S (Join-Path $PSScriptRoot 'res') -A (Join-Path $work 'assets') -I $androidJar -F $unsigned
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo empaquetar el APK.' }
    $sources = @(Get-ChildItem (Join-Path $PSScriptRoot 'src') -Filter '*.java' -Recurse | ForEach-Object { $_.FullName })
    & (Join-Path $jdk 'bin\javac.exe') -encoding UTF-8 --release 8 -classpath $androidJar -d $classes $sources
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo compilar Java.' }
    $classFiles = @(Get-ChildItem $classes -Filter '*.class' -Recurse | ForEach-Object { $_.FullName })
    & (Join-Path $tools 'd8.bat') --lib $androidJar --min-api 26 --output $work $classFiles
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el bytecode Android.' }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::Open($unsigned, [IO.Compression.ZipArchiveMode]::Update)
    try { [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $work 'classes.dex'), 'classes.dex') | Out-Null }
    finally { $zip.Dispose() }
    $aligned = Join-Path $work 'aligned.apk'
    & (Join-Path $tools 'zipalign.exe') -f 4 $unsigned $aligned
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo alinear el APK.' }
    Add-Type -AssemblyName System.Security
    $secret = [System.Security.Cryptography.ProtectedData]::Unprotect(
        [IO.File]::ReadAllBytes($password), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    $env:BOLSILLO_SIGNING_PASSWORD = [Text.Encoding]::UTF8.GetString($secret)
    $signed = Join-Path $work 'signed.apk'
    & (Join-Path $tools 'apksigner.bat') sign --ks $keystore --ks-key-alias bolsillo `
        --ks-pass env:BOLSILLO_SIGNING_PASSWORD --key-pass env:BOLSILLO_SIGNING_PASSWORD --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo firmar el APK.' }
    & (Join-Path $tools 'apksigner.bat') verify --verbose --print-certs $signed
    if ($LASTEXITCODE -ne 0) { throw 'La firma del APK no se pudo verificar.' }
    & (Join-Path $tools 'aapt.exe') dump badging $signed | Select-Object -First 1
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron leer los metadatos del APK.' }
    $outStream = [IO.File]::Open($output, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try {
        $inStream = [IO.File]::OpenRead($signed)
        try { $inStream.CopyTo($outStream) } finally { $inStream.Dispose() }
    } finally { $outStream.Dispose() }
    Write-Output "APK: $output"
} finally {
    Remove-Item Env:\BOLSILLO_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    if (Test-Path $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
