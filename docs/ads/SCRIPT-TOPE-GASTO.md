# Script de tope de gasto en la MCC: instrucciones para Enric (decisión 10b)

**Fecha:** 29 nov 2026 · **Archivo:** `scripts/google-ads/tope-gasto-mcc.js` · **Aprobado:** paquete C, decisión 10b
(investigación §13.1 y PRO-11): «tope en euros al día escrito por cuenta, aviso al pausar y reanudación manual». **Lo
instala una persona** (es código que corre dentro de cuentas reales y pausa campañas); la herramienta no lo instala, no lo
cambia y no deshace lo que haga.

## Qué hace y qué no

- Cada hora mira el **gasto de hoy** (zona horaria de cada cuenta) de las cuentas que tienen tope.
- Si una cuenta **supera su tope**: pausa sus campañas activas, les pone la etiqueta **«Kijutech tope de gasto»** y envía
  **un** correo a la agencia con la cuenta, el gasto, el tope y las campañas.
- **Nunca reanuda solo.** Se reanuda a mano (abajo).
- Una cuenta **sin tope** no se toca nunca. No toca pujas, presupuestos, anuncios ni nada más.
- Funciona **aunque la herramienta esté caída**: es su razón de ser (cubre el gasto desbocado de noche o en fin de semana).
- Viene en **`MODO_PRUEBA = true`**: no pausa nada; solo manda el correo con lo que *habría* hecho.

Es distinto de la **pausa de emergencia** de la herramienta (decisión 10a), que solo pausa por página caída y se reanuda
sola cuando la página vuelve. Este script solo mira el gasto.

## Instalación (unos 15 minutos)

1. **Elegir los topes.** Para cada cuenta, un tope en euros al día que sea claramente anormal (no el presupuesto): por
   ejemplo **2 × el presupuesto diario total de la cuenta**, o 1,5 × el día de más gasto de los últimos 90 días. Google ya
   puede gastar hasta 2 × el presupuesto diario de una campaña en un día: un tope igual al presupuesto pausaría días
   normales. Mínimo aceptado: 5 €.
2. **Dónde poner los topes** (una de dos):
   - En el propio script, en `TOPES` (`'123-456-7890': 150,` por línea). Cambiar un tope = editar el script.
   - O en una **hoja de cálculo de la agencia** (Google Sheets, compartida solo con la agencia): primera pestaña, fila 1
     de títulos `cuenta | tope`, una fila por cuenta. Se pega su URL en `HOJA_TOPES_URL`. Cambiar un tope = editar la hoja.
     La hoja manda sobre `TOPES` en las cuentas que aparezcan en las dos.
3. En `CORREOS`, los correos **de la agencia** que reciben el aviso (nunca de clientes).
4. En Google Ads, entrar en la **MCC** de la agencia → **Herramientas → Acciones masivas → Scripts → «+» → Nuevo script**.
   Nombre: `Kijutech · tope de gasto`. Pegar el contenido entero de `scripts/google-ads/tope-gasto-mcc.js` (con los ajustes
   ya puestos).
5. **Autorizar** (Google pide permiso para leer y cambiar las cuentas y enviar correo con la cuenta de quien autoriza). La
   persona que autoriza debe tener acceso a todas las cuentas con tope.
6. **Vista previa** («Previsualizar»): comprueba en el registro que lee las cuentas sin errores.
7. **Programar cada hora** (Frecuencia → Cada hora).
8. **Una semana en `MODO_PRUEBA = true`.** Si llega algún correo «PRUEBA», mirar si el tope está bien puesto. Si no llega
   ninguno, probarlo bajando a propósito el tope de una cuenta de la agencia a 5 € un día (y volviéndolo a subir).
9. Cuando esté claro, cambiar a `MODO_PRUEBA = false` y guardar. Apuntar la fecha en `docs/PENDIENTES-ENRIC.md`.

## Avisar antes a los clientes

El script pausa campañas de cuentas que muchas veces son del cliente. Antes de pasarlo a `MODO_PRUEBA = false`, quien habla
con cada cliente le cuenta en una frase que existe un freno de gasto (qué tope tiene su cuenta y que, si salta, la agencia le
avisa y lo revisa antes de reanudar). Lo mismo para la pausa por página caída (10a).

## Cuando llega un correo «Tope de gasto superado»

1. Mirar en la cuenta **por qué** subió el gasto (historial de cambios, términos de búsqueda, un presupuesto cambiado).
2. Si era un error (un cero de más, una campaña nueva mal puesta): corregirlo.
3. Si el gasto era legítimo (una campaña nueva o una temporada): **subir el tope** antes de reanudar, o mañana volverá a
   cortar (y hoy también, a la hora siguiente).
4. **Reanudar a mano:** en la cuenta, Campañas → filtro «Etiqueta = Kijutech tope de gasto» → seleccionar → Activar → quitar
   la etiqueta.

## Límites y lo no verificado

- **Retraso:** el gasto de «hoy» llega con hasta ~3 h de retraso [no verificado en scripts]: el corte llega tarde, no antes.
- **50 cuentas por ejecución** (`executeInParallel`): con más, el script avisa por correo y revisa solo las 50 primeras;
  habría que partirlo en dos scripts con listas distintas. Ejecución máxima: 30 minutos.
- **Tipos de campaña:** Búsqueda/Display (`campaigns()`), Performance Max, Shopping, vídeo y Demand Gen si el script los
  expone [no verificado que `videoCampaigns()` permita pausar en todas las versiones; si falla, sale en «Errores» del correo].
- **Moneda:** el tope está en la moneda de cada cuenta (en la agencia, euros).
- **Si una persona reactiva una campaña sin subir el tope**, a la hora siguiente se vuelve a pausar (es lo que se quiere).
- Las pausas salen en el historial de cambios como hechas por un script; la herramienta las ve como «herramienta».
