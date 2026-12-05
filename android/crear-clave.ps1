$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'BolsilloAndroid'
$jdk = (Get-ChildItem (Join-Path $base 'java') -Directory | Select-Object -First 1).FullName
$keytool = Join-Path $jdk 'bin\keytool.exe'
$dir = Join-Path $env:LOCALAPPDATA 'BolsilloSigning'
if (Test-Path $dir) { throw 'La carpeta de firma ya existe. No se generara ni reemplazara otra clave.' }
New-Item -ItemType Directory -Path $dir | Out-Null
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $dir '/grant:r' "*$($sid):(OI)(CI)F" '/inheritance:r' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron restringir los permisos de firma.' }
Add-Type -AssemblyName System.Security
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$env:BOLSILLO_SIGNING_PASSWORD = [Convert]::ToBase64String($bytes)
try {
    $protected = [System.Security.Cryptography.ProtectedData]::Protect(
        [Text.Encoding]::UTF8.GetBytes($env:BOLSILLO_SIGNING_PASSWORD), $null,
        [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes((Join-Path $dir 'password.dpapi'), $protected)
    & $keytool -genkeypair -keystore (Join-Path $dir 'bolsillo.p12') -storetype PKCS12 `
        -alias bolsillo -keyalg RSA -keysize 3072 -validity 10000 `
        -dname 'CN=Bolsillo Android' -storepass:env BOLSILLO_SIGNING_PASSWORD `
        -keypass:env BOLSILLO_SIGNING_PASSWORD
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear la clave. La carpeta se conserva para investigacion.' }
    Write-Output "Clave creada en $dir. Respalda la clave y su contrasena de forma segura."
} finally {
    Remove-Item Env:\BOLSILLO_SIGNING_PASSWORD -ErrorAction SilentlyContinue
}
