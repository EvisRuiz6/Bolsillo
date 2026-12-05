# Cómo subir Bolsillo a GitHub

El código fuente vive desglosado en el repositorio [EvisRuiz6/Bolsillo](https://github.com/EvisRuiz6/Bolsillo).
Para contribuir, trabaja en una rama y revisa el destino antes de publicar:

```bash
git remote -v
git status
git push -u origin NOMBRE-DE-TU-RAMA
```

Después abre una solicitud de cambios hacia `main`. No hace falta reescribir el historial.

## 1. Publicar la vista previa administrativa (GitHub Pages)
1. En el repositorio: **Settings, Pages**.
2. En **Source** elige **GitHub Actions**.
3. Ve a la pestaña **Actions**: el flujo "Publicar en GitHub Pages" se ejecuta solo en cada push a `main`.
4. Al terminar, la vista previa queda en la URL de Pages del repositorio.

Por seguridad, el flujo publica solo el portal administrativo sin datos financieros. Este portal
requiere conexión y no sustituye la PWA ni el APK offline. El esquema adicional y los privilegios
administrativos requieren revisión y aprobación específica, como se explica en el README.

## 2. Pruebas automáticas
El flujo "Pruebas" corre `npm test` en cada push y pull request. Puedes ejecutarlo local con `npm test` (Node 18 o superior).

## Antes de publicar
- En `LICENSE` cambia "Bolsillo contributors" por tu nombre si quieres.
- Si cambias archivos que usa la app sin conexión, sube el número de `CACHE` en `sw.js` (por ejemplo `bolsillo-v2`) para que los teléfonos descarguen la versión nueva.
