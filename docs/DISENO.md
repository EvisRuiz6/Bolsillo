# Notas de diseño

**Idea:** una alcancía de escritorio: cálida, táctil y sin ruido. El único elemento memorable es el
teclado de captura con teclas gruesas que se hunden al pulsarlas, y el botón de moneda amarilla.
Todo lo demás es discreto.

## Paleta
- Salvia pálida `#E9F0ED` (fondo)
- Tinta verde oscuro `#16302B` (texto y tarjeta de patrimonio)
- Moneda `#F4B83D` (acción principal)
- Verde ingreso `#14705C`
- Coral gasto `#C8432F`

En modo oscuro se usan equivalentes de mayor luminosidad (`prefers-color-scheme`).

## Tipografía
Una sola familia de sistema con terminaciones redondeadas (`ui-rounded`, Nunito, Segoe UI como respaldo).
Sin fuentes remotas, para que la app cargue igual sin conexión.

## Principios
- Móvil primero; en pantallas anchas se centra en una columna de 560 px.
- Foco visible, objetivos táctiles de al menos 44 px, movimiento reducido respetado.
- El color nunca es el único indicador: los gastos llevan signo `−` y los ingresos `+`.
- Los textos nombran la acción ("Guardar", "Registrar el primero"), no el mecanismo.
