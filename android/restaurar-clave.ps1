$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'BolsilloAndroid'
$jdk = (Get-ChildItem (Join-Path $base 'java') -Directory | Select-Object -First 1).FullName
$source = Read-Host 'Ruta completa del respaldo PKCS12'
if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw 'No se encuentra el respaldo.' }
$dir = Join-Path $env:LOCALAPPDATA 'BolsilloSigning'
if (Test-Path $dir) { throw 'La carpeta de firma ya existe; no se reemplazara.' }
$inputPassword = Read-Host 'Contrasena del respaldo' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($inputPassword)
try { $env:BOLSILLO_BACKUP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
New-Item -ItemType Directory -Path $dir | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $dir '/grant:r' "*$($sid):(OI)(CI)F" '/inheritance:r' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron restringir los permisos de firma.' }
Add-Type -AssemblyName System.Security
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$env:BOLSILLO_SIGNING_PASSWORD = [Convert]::ToBase64String($bytes)
try {
    & (Join-Path $jdk 'bin\keytool.exe') -importkeystore -srckeystore $source -srcstoretype PKCS12 `
        -srcalias bolsillo -srcstorepass:env BOLSILLO_BACKUP_PASSWORD -destkeystore (Join-Path $dir 'bolsillo.p12') `
        -deststoretype PKCS12 -destalias bolsillo -deststorepass:env BOLSILLO_SIGNING_PASSWORD `
        -destkeypass:env BOLSILLO_SIGNING_PASSWORD -noprompt
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo restaurar la clave. La carpeta se conserva para investigacion.' }
    $protected = [System.Security.Cryptography.ProtectedData]::Protect(
        [Text.Encoding]::UTF8.GetBytes($env:BOLSILLO_SIGNING_PASSWORD), $null,
        [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    [IO.File]::WriteAllBytes((Join-Path $dir 'password.dpapi'), $protected)
    Write-Output 'Clave restaurada. Comprueba que su huella coincide con la publicada.'
} finally {
    Remove-Item Env:\BOLSILLO_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:\BOLSILLO_BACKUP_PASSWORD -ErrorAction SilentlyContinue
}
