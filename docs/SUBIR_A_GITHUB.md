# Cómo subir Bolsillo a GitHub

Esta carpeta ya es un repositorio git con un commit inicial. Solo falta crear el repositorio vacío en GitHub y enviarlo.

## 1. Crear el repositorio en GitHub
1. Entra a https://github.com/new
2. Nombre: `bolsillo` (o el que prefieras).
3. Déjalo **vacío**: no marques README, .gitignore ni licencia (ya vienen incluidos).
4. Elige Público o Privado y crea el repositorio. (GitHub Pages gratuito requiere repositorio público, salvo en planes de pago.)

## 2. Enviar el código
Abre una terminal dentro de esta carpeta y ejecuta (cambia `TU-USUARIO`):

```bash
git config user.name  "Tu Nombre"
git config user.email "tu-correo@ejemplo.com"
# junta los commits en uno solo, con tu nombre como autor
git reset --soft $(git rev-list --max-parents=0 HEAD)
git commit --amend --reset-author -m "Bolsillo 1.0"

git remote add origin https://github.com/TU-USUARIO/bolsillo.git
git push -u origin main
```

Con GitHub CLI también sirve, en un solo paso:

```bash
gh repo create bolsillo --public --source=. --push
```

## 3. Publicar la app (GitHub Pages)
1. En el repositorio: **Settings, Pages**.
2. En **Source** elige **GitHub Actions**.
3. Ve a la pestaña **Actions**: el flujo "Publicar en GitHub Pages" se ejecuta solo en cada push a `main`.
4. Al terminar, la app queda en `https://TU-USUARIO.github.io/bolsillo/`.

Abre esa dirección en el teléfono y usa "Agregar a la pantalla de inicio": desde ahí funciona sin conexión.

## 4. Pruebas automáticas
El flujo "Pruebas" corre `npm test` en cada push y pull request. Puedes ejecutarlo local con `npm test` (Node 18 o superior).

## Antes de publicar
- En `LICENSE` cambia "Bolsillo contributors" por tu nombre si quieres.
- Si cambias archivos que usa la app sin conexión, sube el número de `CACHE` en `sw.js` (por ejemplo `bolsillo-v2`) para que los teléfonos descarguen la versión nueva.
