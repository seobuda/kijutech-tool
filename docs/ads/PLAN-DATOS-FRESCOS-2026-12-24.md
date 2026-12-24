# Google Ads: datos frescos y cuenta nueva útil el primer día

Propuesta del 24 dic 2026. Enric la aprueba a falta de una auditoría de Fable 5.2. Base: `a5548d83` (en `main`, sin desplegar;
producción está en `6477ab80`).

## Objetivo
- Que el cambio de día no deje huecos ni información contradictoria.
- Que Eury (gestora de Google Ads) vea cada hora cómo va el día.
- Que una cuenta nueva se pueda trabajar el primer día, con 12 meses de datos.
- Que los avisos de bajada tengan en cuenta la época del año.

## Hechos
- Acceso Basic confirmado por Enric el 24 dic: 15.000 operaciones al día en producción. Tope propio actual: 2.500.
- 29 cuentas en Europe/Madrid (sin comprobar una a una). Consumo estimado: 79 operaciones por cuenta y día, 2.291 en total.
- Métricas a las 06:30, 13:00 y 19:00; latido cada hora de 07 a 22 con impresiones, clics, gasto y conversiones de hoy por
  campaña y hora. Eury casi no ve esos datos.
- Un día se da por completo 3 h después de su medianoche si el total cuadra con la suma de campañas (`lib/ads/rules.ts`). El
  cuadre no detecta retrasos: los dos lados salen de Google a la vez.
- Google (support.google.com/google-ads/answer/2544985): clics, impresiones, coste y conversiones de último clic, objetivo de
  1 hora. Conversiones propias con otra atribución, unas 15 h; importadas de Analytics, 12 a 24 h. Ajustes posteriores por
  clics no válidos y conversiones tardías.
- Cupo: el código supone reinicio a medianoche del Pacífico (09:00 de Madrid). La documentación habla de 24 h deslizantes.
- Historial al añadir una cuenta: campañas y conversiones, 180 días con preferencia y hasta 37 meses de fondo (300
  operaciones al día entre todas); búsquedas y dispositivos, 92 días; grupos, palabras y anuncios, 32; cambios, 29 (Google no da
  más); horas, solo desde el alta. Retención del detalle: 400 días.
- Posible defecto: si el tope diario del historial antiguo está gastado, una cuenta nueva no encola ni sus 180 días recientes
  (`lib/ads/sync.ts:315-316`).
- La auditoría y las búsquedas de una cuenta nueva esperan a la franja 09:15-12:15; el detalle, a las 12:00.
- «Por qué cambian» ya compara con el año anterior (−364 días). Los avisos y el diagnóstico solo comparan con semanas recientes.

## Propuesta
1. **Tope a 13.000.** No 15.000: pausar y reanudar pueden usar tope × 1,1 + 50. Historial antiguo, de 300 a unas 3.000.
2. **Cierre del día.** 00:15 descarga de ayer, visible como «provisional», las reglas siguen con la última comprobación. 03:10
   ayer completo y evaluación. 06:30, 13:00 y 19:00 corrigen. Un cero de conversiones de un solo día no avisa hasta la pasada de
   las 19:00.
3. **Hoy por horas.** «Hoy hasta las 11:00» en Mi día y en la ficha: gasto, clics y conversiones provisionales, con el latido
   actual. Después, y solo tras medir la cola unos días, campañas y conversiones de hoy cada hora con más detalle.
4. **Cuenta nueva.** El primer día: 12 meses de campañas, búsquedas, grupos, palabras y anuncios con preferencia; auditoría y
   búsquedas sin esperar a la mañana siguiente; indicador de avance de la descarga; arreglo del posible defecto. Para las 29
   actuales, relleno del detalle hasta 12 meses de fondo.
5. **Año anterior.** En «Todas las cuentas» y en los avisos de bajada: decir si la bajada también ocurrió el año pasado.

Coste estimado: 3.500 operaciones al día con 29 cuentas y 7.300 con 60, con el punto 3 completo.

## Alternativas consideradas
- No cambiar el horario y conservar solo la última comprobación (lo ya construido): sirve, pero ayer no llega hasta las 06:30.
- Una sola descarga a las 23:59 o a las 00:00: pierde los últimos datos y puede dar falsos ceros.
- Descarga completa cada hora: 4.611 operaciones con 29 cuentas, más carga en la cola y poco beneficio sobre el punto 3.

## Sin verificar
- Duración real de cada descarga y capacidad de la cola (3 trabajos a la vez, compartida con SEO y Operaciones).
- Filas que añade el detalle de 12 meses (disco del servidor al 77 %, 119 de 154 GB).
- Qué modelo de atribución usa cada cuenta.

---

# Versión 2, tras tres auditorías de Fable 5.2 (24 dic 2026): esto es lo que se construye

Las tres dan ADELANTE CON CAMBIOS. Mandan estas decisiones sobre la propuesta de arriba.

## Decisiones
| Tema | Decisión | Motivo |
|---|---|---|
| Tope propio | 6.500 ahora; máximo de Ajustes 13.500 | 2 × (6.500 × 1,1 + 50) = 14.400: seguro también si Google cuenta 24 h deslizantes. El plan gasta unas 3.500 |
| 00:15 | Se quita | Ayer no se puede cerrar hasta 3 h después de medianoche; nadie lo mira y las reglas no lo usarían |
| Cierre | Uno por cuenta, «cierre del día + 10 min» en SU huso (03:10 en Madrid) | Cambios de hora y cuentas en otro huso |
| Conversiones de ayer | No cuentan para reglas de conversiones hasta las 15:00 de la cuenta. Gasto, clics, impresiones y estado, desde el cierre | Google tarda hasta 15 h con atribución que no sea de último clic; no sabemos cuál usa cada acción |
| Regla «cero hasta las 19:00» | Se descarta | Con el volumen de estas cuentas no protege de nada |
| Hoy | Sin cifras por cuenta en Mi día: una línea de cartera. Tarjeta «Aún no cuentan» en la ficha. Excepciones como tareas | De 2 a 5 clics a las 11:00: enseñarlo por cuenta empuja a tocar por ruido |
| Más métricas cada hora | Se descarta. A cambio, estado cada 3 h (cuenta, campañas, anuncios rechazados) | Es lo que de verdad hay que ver el mismo día |
| Gasto desbocado | Se quita la exigencia de conversiones típicas | Hoy no puede saltar en casi ninguna cuenta |
| Cuenta nueva | Campañas 14 meses con preferencia; búsquedas y palabras 92 días a diario y hasta 13 meses de fondo por tramos; grupos y anuncios 92 días; 28 días por horas; auditoría y búsquedas sin esperar a la mañana | «También bajó» necesita dos periodos de hace un año |
| Año anterior | Solo anota: nunca rebaja ni esconde un aviso | No excusar una caída real |
| Vocabulario | «sin cerrar» y «cerrado». «Provisional» no se usa para un día | Ya tenía cinco significados |

Para otra tanda: factor de temporada que descuente la época (R3) y sustituya al calendario fijo de `diagnosis-calendar.ts`; base de
26 semanas en cuentas pequeñas (R4); deriva lenta anual; retención del detalle por encima de 400 días.

## Reparto
- **A, reloj y reglas:** cierre por cuenta (fuera de `METRIC_SLOTS`, incluye las horas 22 y 23 de ayer), sin interrupciones entre
  el cierre y las 06:30 salvo cuenta que no sirve; madurez de conversiones hasta las 15:00; gasto desbocado; estado cada 3 h;
  `espera-ayer.ts` y `avisoSinAyer`. Archivos: `register.ts` (programación), `quota.ts` (calendario y previsión), `sync.ts`
  (latido, métricas, estado), `findings.ts`, `finding-rules.ts`, `diagnosis.ts`, `alerts.ts`, `espera-ayer.ts`,
  `hoy-cartera.ts` (`avisoSinAyer`, `dataDayText`).
- **B, cupo y relleno:** máximo 13.500, cortacircuitos tras cupo agotado de Google, defecto de `sync.ts:315-316`, alta sin esperas,
  relleno por tramos con cursor, clase «fondo», tope propio y una cuenta a la vez; `lib/ads/avance-descarga.ts`. Archivos:
  `settings.ts`, `client.ts`, `store.ts`, `detail-store.ts`, `terms.ts`, `lib/ads/backfill.ts` (nuevo), `dia-cero-rules.ts`,
  `sync.ts` solo en `syncSchedules`/historial, `register.ts` solo para registrar su trabajo al final.
- **C, pantallas:** línea de hoy en Mi día, tarjeta «Aún no cuentan», «Poniendo al día la cuenta · n de 5», año anterior en Todas
  las cuentas, Por qué y avisos de caída, textos y documentos de arquitectura de información.
- **Contrato:** el tipo `AvanceDescarga` de `lib/ads/avance-descarga.ts`. B lo rellena; C solo lo consume.
- Sin migraciones ni dependencias. Si alguien necesita una, para y lo dice.
