# Bolsillo
App con el objetivo de manejo de finanza claro: libro de gastos e ingresos que funciona
**sin conexión** y **sin anuncios**. Los libros locales no requieren registro;
compartirlos requiere una cuenta y conexión.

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
| Metas de ahorro | Aportes como gastos y retiros como ingresos, vinculados a su historial y a las cuentas. El ahorro se cuenta una sola vez en el patrimonio. |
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

**Instalarla en el teléfono:** utiliza el APK de GitHub Releases o sirve la PWA desde un hosting
estático de confianza y usa "Agregar a la pantalla de inicio". GitHub Pages solo publica por ahora
la vista previa administrativa descrita más abajo.

## Android

El APK funciona sin conexión desde Android 8 (API 26). El almacenamiento de la app es independiente
del navegador/PWA: para trasladar datos, exporta una copia JSON en la PWA y restáurala en la app.
Actualizaciones con el mismo paquete y firma conservan los datos; desinstalar puede borrarlos, por
lo que conviene respaldarlos antes.

En Ajustes, **Buscar actualización** consulta la última publicación de
`EvisRuiz6/Bolsillo` en GitHub Releases. Requiere internet y un archivo llamado `bolsillo.apk`
con huella SHA-256 publicada por GitHub y una etiqueta sencilla (letras, números, punto, guion o
guion bajo). Comprueba huella, paquete, firma y código de versión antes
de abrir el instalador de Android; este vuelve a comprobar la firma. La instalación requiere
confirmación manual y, si Android lo solicita, autorización para instalar desde Bolsillo. Si no
hay una publicación compatible, la app lo informa. No se publica ninguna versión automáticamente.

Para compilar en Windows, instala el JDK 17 y el SDK de Android 35 con build-tools 35.0.0 bajo
`%LOCALAPPDATA%\BolsilloAndroid` como `java` y `sdk`; después ejecuta
`powershell -ExecutionPolicy Bypass -File android\compilar.ps1`. El resultado se guarda en
`%USERPROFILE%\Documents\Bolsillo`; el script no sobrescribe un APK existente. Incrementa
`versionCode` y `versionName` en `android\AndroidManifest.xml` para cada actualización. Mantén
el paquete `com.evisruiz6.bolsillo` y la misma clave: Android rechaza actualizaciones con otra firma.

La clave está fuera del repositorio en `%LOCALAPPDATA%\BolsilloSigning`; su contraseña está protegida
con DPAPI para el usuario actual de Windows, que no permite recuperarla en otra cuenta por sí sola.
Para un respaldo transportable ejecuta `powershell -ExecutionPolicy Bypass -File
android\respaldar-clave.ps1` en un terminal local, elige una ruta segura y una contraseña nueva
cuando el script la solicite. Guarda el archivo cifrado y la contraseña por separado en lugares
seguros; nunca los subas a GitHub ni los envíes por chat. Para restaurar en otra cuenta usa
`android\restaurar-clave.ps1` de la misma manera y comprueba la huella del certificado. Perder la
clave o su contraseña impide crear actualizaciones de esta instalación.

## Libros compartidos: integración en preparación

La interfaz y la sincronización están implementadas, pero **la compartición aún no está lista
para uso real**. El administrador informó que ejecutó la migración; la API rechaza las consultas
anónimas a las cuatro tablas y a una función de lectura. Esto no verifica el resto del esquema ni
sustituye las pruebas autenticadas en Supabase.

El SQL está en `supabase/migrations/202612040001_shared_books.sql`. Antes de usar la función,
hay que validar con usuarios de prueba autorizados los roles, las invitaciones, la revocación,
los conflictos y Realtime. No uses datos financieros reales durante esas pruebas. No se necesitan
contraseñas ni claves `service_role` en el código o en el chat.

En Ajustes, **Compartir libros** comprueba la API antes de ofrecer acceso o registro. Una cuenta
confirmada puede compartir una **copia separada** del libro local, incluidos sus recibos, e invitar a
otra cuenta verificada como lector o editor. Solo el propietario puede cambiar o revocar permisos.
Los cambios se guardan con control de versión; si otro usuario editó el libro o no se puede confirmar
el resultado, se conserva un borrador local que se puede descargar antes de descartarlo y recargar.
Los libros compartidos se pueden leer sin conexión, pero la edición requiere conexión, permisos
vigentes y sincronización. Una copia JSON normal incluye solamente libros locales.

Las copias compartidas y los borradores son datos locales **sin cifrar** y pueden leerse en el mismo
dispositivo; la lectura offline tras reiniciar no verifica la identidad. Una revocación no puede
borrar inmediatamente lo descargado en un dispositivo desconectado. Al reconectar se comprueban los
permisos y se borran las copias revocadas, incluidos sus borradores. Cambiar o cerrar la cuenta
elimina sus copias locales; antes deben conservarse o descartarse los borradores pendientes.
Los tokens solo viven en memoria y se requiere iniciar sesión de nuevo al reiniciar para editar.
Nunca incluyas una clave `service_role` ni contraseñas en la aplicación o el repositorio.

Para invitar, el propietario inicia sesión, selecciona el libro local, comparte una copia, abre
esa copia y usa **Administrar permisos > Invitar** con el correo verificado de la otra cuenta.
La persona invitada debe iniciar sesión con ese correo y consultar **Invitaciones** en
**Ajustes > Compartir libros**. **Actualizar** vuelve a consultar o reintenta la conexión; la
pantalla distingue una lista vacía de una sesión ausente, falta de conexión o error de consulta.

## Portal de administración: vista previa

`admin.html` inicia sesión con Supabase, mantiene los tokens solo en memoria y verifica el
privilegio en el servidor. No abre libros ni datos financieros: el aislamiento real de la
compartición aún no se ha validado con usuarios autorizados. La administración de libros,
movimientos, metas e informes se realiza en la PWA enlazada desde el portal, no dentro de este.
GitHub Pages publica la PWA y el portal por decisión del propietario, sin esperar pruebas
autenticadas. Los libros locales pertenecen al perfil del navegador, no a una sesión: cualquier
persona que lo use puede verlos. No uses un navegador compartido para datos privados. La PWA y
el APK conservan su modo offline; los permisos reales y Realtime siguen sin validar.

La migración adicional `supabase/migrations/202612040002_administration.sql` crea un registro de
administrador único por UUID y funciones de consulta protegidas, pero no asigna ningún administrador.
En el proyecto configurado se confirmó una única fila con el UUID de la cuenta designada y que la
tabla y ambas funciones rechazan el acceso anónimo. Esto no valida los permisos autenticados.
No vuelvas a ejecutar la migración ni cambies privilegios sin aprobación específica. Para otro
proyecto, antes de asignar el UUID, un administrador debe verificar en Supabase Auth
que pertenece exactamente a la cuenta designada por el propietario y que su correo está
confirmado. Tras la aprobación para ambos cambios, puede ejecutar la migración y luego asignar
ese UUID verificado en SQL Editor:

```sql
insert into public.bolsillo_administrator(user_id)
select id from auth.users
where id = 'UUID-VERIFICADO'::uuid and email_confirmed_at is not null;
```

La asignación no usa el correo proporcionado por el cliente; el servidor compara `auth.uid()`
con el UUID registrado. El portal ofrece únicamente una lista paginada de cuentas y un enlace
a GitHub Releases y al panel de usuarios de Supabase. No modifica usuarios ni versiones: esas
operaciones requieren un backend seguro o los paneles oficiales. Las pruebas locales no sustituyen la
validación con cuentas autorizadas antes de usarlo con datos reales.

## Estructura

```
index.html              Página única
admin.html              Vista previa de administración, sin datos financieros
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
android/                Contenedor Android y scripts locales de firma y compilación
icons/                  Logo original y variantes locales para instalación PWA
supabase/migrations/    Esquema de libros compartidos (pendiente de validación autenticada)
```

La PWA utiliza PNG normales, un icono con margen para máscaras y un icono para iOS. Android
utiliza un icono adaptable con fondo y primer plano separados; los recursos web se incluyen
en el APK y en la caché sin conexión.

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

Los aportes a metas se registran como gastos y reducen el saldo disponible de la cuenta; los retiros
se registran como ingresos. El ahorro de la meta se añade al patrimonio una sola vez. Editar o borrar
un movimiento de meta actualiza también su historial, y no se permiten cambios que produzcan saldos
negativos en la meta o consuman fondos reservados de metas antiguas pendientes.

Los historiales anteriores no guardaban la cuenta de cada operación y algunos importes iniciales no
tenían fecha. Por eso se conservan sin cambios y se solicita confirmar la cuenta de cada operación y
las fechas faltantes en Planes antes de convertirlos. Hasta entonces siguen reservados en la cuenta
vinculada anterior. Se conserva una copia local anterior a la migración en
`bolsillo.datos.antes-metas.v3`; descarga también una copia JSON. Los movimientos vinculados a metas
aparecen en el CSV para consulta, pero para restaurar sus vínculos se necesita una copia JSON.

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
npm ci          # instala la dependencia de pruebas de PostgreSQL embebido
npm test        # requiere Node 18 o superior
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
