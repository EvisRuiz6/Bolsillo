# Bolsillo
App con el objetivo de manejo de finanza claro: libro de gastos e ingresos que funciona
**sin conexión**, **sin registro** y **sin anuncios**.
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
| Inicio | Resumen mensual y tarjetas de metas con su avance; acceso a los movimientos y al detalle de cada meta. |
| Emojis | Biblioteca local por categorías para libros, categorías y metas; también permite escribir o pegar emojis propios. |
| Calendario | Consulta ingresos y gastos por día, cambia de mes y selecciona una fecha para ver sus movimientos. |
| Libros | Varios libros independientes (vida diaria, trabajo, viajes, fondo de los niños), cada uno con su moneda base. |
| Cuentas | Efectivo, cuenta bancaria, tarjeta de crédito y cuenta virtual, con saldo inicial y moneda propia. |
| Transferencias | Mueven dinero entre cuentas, incluso de monedas distintas. |
| Miembros | Gastos por persona (pareja, hijos, padres). |
| Monedas | 17 monedas con tasas de cambio editables por libro. |
| Presupuesto | Tope mensual total y por categoría, con lo que queda por día. Las categorías pueden excluirse del presupuesto (por ejemplo, préstamos). |
| Análisis | Rango de fechas, gráfico circular por categoría, tendencia y filtros por categoría, cuenta, miembro y etiqueta. |
| Patrimonio | Activos, pasivos, patrimonio neto y su evolución de los últimos 6 meses. |
| Metas de ahorro | Reservas vinculadas a cuentas, historial de aportes y retiros, sin sumar dinero al patrimonio. |
| Recordatorios | Gastos e ingresos semanales o mensuales, confirmados al abrir la app. |
| Recibos y búsqueda | Adjunta imágenes pequeñas y busca por nota, monto o fecha en el mes seleccionado. |
| Copia de seguridad | Exporta e importa JSON; exporta e importa movimientos CSV del mismo libro. |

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
js/emoji.js             Biblioteca local de emojis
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

La moneda predeterminada es GTQ (Q). La migración de libros anteriores cambia su moneda base y las
cuentas que usaban esa moneda a GTQ **sin convertir importes numéricos**. Las demás cuentas conservan
su moneda. Se guarda una copia previa en la clave local `bolsillo.datos.antes-gtq.v1`, antes de escribir
la migración; descarga también una copia JSON. Las tasas anteriores se conservan en el libro como
`previousRates` y no se reutilizan para convertir a GTQ. Si falta una tasa, no se inventa una
equivalencia. Los movimientos guardan su tasa histórica; la evolución del patrimonio utiliza tasas
fechadas y el patrimonio actual usa la tasa vigente.
En libros migrados desde otra moneda base, las tasas antiguas de movimientos en monedas distintas
no se interpretan como GTQ: se conserva el valor anterior y se solicita confirmar la tasa histórica
en cada movimiento antes de incluirlo en los informes. La actualización desde la versión 2 conserva
además una copia previa en `bolsillo.datos.antes-tasas.v2`; por precaución, marca como no verificadas
las tasas de esos movimientos aunque alguna pudiera haberse introducido después de la migración.

Al iniciar por primera vez aparece una guía breve y opcional; se puede cerrar y volver a abrir desde
Ajustes. No se vuelve a mostrar automáticamente tras descartarla.

Las metas reservan parte de una cuenta, sin añadir un segundo saldo al patrimonio. No se permite
crear una reserva sin fondos ni registrar cambios que incrementen un déficit de reservas. Las metas
antiguas conservan su importe inicial y deben vincularse a una cuenta con fondos suficientes.

Los recordatorios solo aparecen cuando se abre la aplicación. Cada vencimiento pendiente se registra
manualmente en Planes. Las notificaciones con la aplicación cerrada no están garantizadas en una PWA
sin conexión. Los recibos JPEG, PNG o WebP están limitados a 150 KB cada uno y ocupan almacenamiento
local; si se agota, se rechaza el cambio. Los recibos forman parte de la copia JSON, no del CSV.

Las copias JSON contienen datos y recibos sin cifrar: guárdalas en un lugar seguro. Puedes subirlas
manualmente a Google Drive, pero Bolsillo no ofrece conexión, autorización ni sincronización automática
con Drive. El CSV sirve para intercambiar movimientos del mismo libro con sus identificadores de cuenta
y categoría existentes; no es una copia completa y rechaza duplicados.

## Pruebas

```bash
npm test        # requiere Node 18 o superior; no instala dependencias
```

## Ideas pendientes

- Préstamos y deudas con seguimiento de pagos.
- Respaldo cifrado.
- Más idiomas (hoy solo español).

## Nota legal

Bolsillo es un proyecto independiente, inspirado en la idea general de las aplicaciones de libro de
cuentas sin conexión. El código, el diseño, los textos y el icono son originales; no se copió código,
imágenes ni marcas de ninguna otra aplicación y no tiene relación con sus autores.

Licencia MIT, ver [LICENSE](LICENSE).
