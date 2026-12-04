# Cómo subir Bolsillo a GitHub

El código fuente vive desglosado en el repositorio [EvisRuiz6/Bolsillo](https://github.com/EvisRuiz6/Bolsillo).
Para contribuir, trabaja en una rama y revisa el destino antes de publicar:

```bash
git remote -v
git status
git push -u origin NOMBRE-DE-TU-RAMA
```

Después abre una solicitud de cambios hacia `main`. No hace falta reescribir el historial.

## 1. Publicar la app (GitHub Pages)
1. En el repositorio: **Settings, Pages**.
2. En **Source** elige **GitHub Actions**.
3. Ve a la pestaña **Actions**: el flujo "Publicar en GitHub Pages" se ejecuta solo en cada push a `main`.
4. Al terminar, la app queda en `https://TU-USUARIO.github.io/bolsillo/` si Pages está habilitado para ese repositorio.

Abre esa dirección en el teléfono y usa "Agregar a la pantalla de inicio": desde ahí funciona sin conexión.

## 2. Pruebas automáticas
El flujo "Pruebas" corre `npm test` en cada push y pull request. Puedes ejecutarlo local con `npm test` (Node 18 o superior).

## Antes de publicar
- En `LICENSE` cambia "Bolsillo contributors" por tu nombre si quieres.
- Si cambias archivos que usa la app sin conexión, sube el número de `CACHE` en `sw.js` (por ejemplo `bolsillo-v2`) para que los teléfonos descarguen la versión nueva.
