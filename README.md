# Bolsillo

Libro de gastos e ingresos que funciona **sin conexión**, **sin registro** y **sin anuncios**.
Tus datos se guardan en tu propio dispositivo.

Es una aplicación web progresiva (PWA) escrita en JavaScript plano: no necesita instalar dependencias
ni compilar nada. Se puede abrir en el navegador del teléfono o del computador y agregar a la pantalla de inicio.

| Diario | Análisis | Planes |
|---|---|---|
| ![Diario](docs/captura-diario.png) | ![Análisis](docs/captura-analisis.png) | ![Planes](docs/captura-planes.png) |

## Funciones

| Área | Qué hace |
|---|---|
| Registro rápido | Teclado con calculadora integrada (suma, resta, multiplicación, división). Categoría, cuenta, miembro, etiquetas, fecha y nota. |
| Libros | Varios libros independientes (vida diaria, trabajo, viajes, fondo de los niños), cada uno con su moneda base. |
| Cuentas | Efectivo, cuenta bancaria, tarjeta de crédito y cuenta virtual, con saldo inicial y moneda propia. |
| Transferencias | Mueven dinero entre cuentas, incluso de monedas distintas. |
| Miembros | Gastos por persona (pareja, hijos, padres). |
| Monedas | 17 monedas con tasas de cambio editables por libro. |
| Presupuesto | Tope mensual total y por categoría, con lo que queda por día. Las categorías pueden excluirse del presupuesto (por ejemplo, préstamos). |
| Análisis | Rango de fechas, gráfico circular por categoría, tendencia y filtros por categoría, cuenta, miembro y etiqueta. |
| Patrimonio | Activos, pasivos, patrimonio neto y su evolución de los últimos 6 meses. |
| Metas de ahorro | Monto objetivo, aportes y retiros, y cuánto ahorrar al mes para llegar a la fecha límite. |
| Copia de seguridad | Exporta e importa un archivo JSON. |

## Cómo usarla

**Opción 1, sin instalar nada:** abre `index.html` con doble clic. Funciona, pero el modo sin conexión
y la instalación como app requieren servirla por `http`.

**Opción 2, servidor local (recomendado):**

```bash
python3 -m http.server 8080
# abre http://localhost:8080
```

**Instalarla en el teléfono:** el repositorio incluye un flujo que la publica en GitHub Pages en cada push a `main`
(guía en [docs/SUBIR_A_GITHUB.md](docs/SUBIR_A_GITHUB.md)). Desde el navegador del teléfono usa "Agregar a la pantalla de inicio".
También sirve cualquier hosting estático (Netlify, Cloudflare Pages).

## Estructura

```
index.html              Página única
.github/workflows/      Pruebas automáticas y publicación en GitHub Pages
manifest.webmanifest    Metadatos de la PWA
sw.js                   Service worker (caché para uso sin conexión)
css/styles.css          Estilos, con modo claro y oscuro automáticos
js/calc.js              Calculadora de montos (sin eval)
js/store.js             Modelo de datos, persistencia y cálculos financieros
js/charts.js            Gráficos SVG (dona y línea)
js/app.js               Interfaz y acciones
tests/                  Pruebas automáticas de la lógica
docs/                   Capturas y notas de diseño
```

## Modelo de datos

Todo vive en `localStorage` bajo la clave `bolsillo.datos.v1`:

```
estado
└─ libros[]
   ├─ moneda base, nombre, emoji
   ├─ cuentas[]       { nombre, tipo, moneda, saldo inicial }
   ├─ miembros[]
   ├─ categorías[]    { tipo: gasto | ingreso, icono, ¿cuenta para el presupuesto? }
   ├─ etiquetas[]
   ├─ tasas { MONEDA: valor en moneda base }
   ├─ movimientos[]   { tipo, monto, fecha, cuenta, categoría, miembro, etiquetas, nota }
   ├─ presupuestos    { total, porCategoría }
   └─ metas[]
```

El saldo de una cuenta no se guarda: se calcula a partir del saldo inicial y los movimientos,
así que editar o borrar un movimiento nunca deja saldos descuadrados.

## Pruebas

```bash
npm test        # requiere Node 18 o superior; no instala dependencias
```

## Ideas pendientes

- Movimientos recurrentes y recordatorios.
- Exportar a CSV / Excel.
- Préstamos y deudas con seguimiento de pagos.
- Respaldo cifrado.
- Más idiomas (hoy solo español).

## Nota legal

Bolsillo es un proyecto independiente, inspirado en la idea general de las aplicaciones de libro de
cuentas sin conexión. El código, el diseño, los textos y el icono son originales; no se copió código,
imágenes ni marcas de ninguna otra aplicación y no tiene relación con sus autores.

Licencia MIT, ver [LICENSE](LICENSE).
