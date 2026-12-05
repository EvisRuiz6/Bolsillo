$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'BolsilloAndroid'
$jdk = (Get-ChildItem (Join-Path $base 'java') -Directory | Select-Object -First 1).FullName
$sign = Join-Path $env:LOCALAPPDATA 'BolsilloSigning'
$destination = Read-Host 'Ruta completa para el respaldo PKCS12 (debe ser un archivo nuevo)'
if (!$destination -or (Test-Path -LiteralPath $destination)) { throw 'La ruta esta vacia o el archivo ya existe.' }
$first = Read-Host 'Contrasena nueva para el respaldo (minimo 12 caracteres)' -AsSecureString
$second = Read-Host 'Repite la contrasena nueva' -AsSecureString
$firstPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($first)
$secondPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($second)
try {
    $env:BOLSILLO_BACKUP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($firstPtr)
    $confirmation = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secondPtr)
    if ($env:BOLSILLO_BACKUP_PASSWORD.Length -lt 12 -or $env:BOLSILLO_BACKUP_PASSWORD -cne $confirmation) {
        throw 'Las contrasenas no coinciden o tienen menos de 12 caracteres.'
    }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($firstPtr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secondPtr)
    $confirmation = $null
}
Add-Type -AssemblyName System.Security
$secret = [System.Security.Cryptography.ProtectedData]::Unprotect(
    [IO.File]::ReadAllBytes((Join-Path $sign 'password.dpapi')), $null,
    [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
$env:BOLSILLO_SIGNING_PASSWORD = [Text.Encoding]::UTF8.GetString($secret)
try {
    & (Join-Path $jdk 'bin\keytool.exe') -importkeystore -srckeystore (Join-Path $sign 'bolsillo.p12') `
        -srcstoretype PKCS12 -srcalias bolsillo -srcstorepass:env BOLSILLO_SIGNING_PASSWORD `
        -destkeystore $destination -deststoretype PKCS12 -destalias bolsillo `
        -deststorepass:env BOLSILLO_BACKUP_PASSWORD -destkeypass:env BOLSILLO_BACKUP_PASSWORD
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $destination -PathType Leaf)) { throw 'No se pudo crear el respaldo.' }
    Write-Output 'Respaldo creado. Guarde la contrasena nueva por separado en un gestor seguro.'
} finally {
    Remove-Item Env:\BOLSILLO_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:\BOLSILLO_BACKUP_PASSWORD -ErrorAction SilentlyContinue
}
