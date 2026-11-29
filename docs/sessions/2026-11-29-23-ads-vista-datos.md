# Google Ads · pestaña «Datos» de la cuenta (por días, campaña, acción y hora)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-vista-datos (sale de main `469bc4c7`)  
**Commit:** 73eee4a4

> Segunda vuelta (revisión de Fable, «desplegable tras 3 arreglos»), al final del documento.

## Qué se construyó
Petición de Enric: Eury tiene que poder ver los datos por días y por horas desde la herramienta para comprobar lo que dicen los
hallazgos y diagnosticar por su cuenta. Vista acotada y de solo lectura sobre lo ya descargado; no replica Google Ads.

- `lib/ads/datos.ts` (nuevo, puro): periodo de la URL (`parsePeriod`, tope 400 días), agregación por día (`buildDays`,
  «sin datos» frente a 0), totales y comparación (`totalsOf`, `compareTotals`), por campaña, por acción (`actionPivot`, con
  el retraso de importadas y subidas), por horas (`hourlyDay`) y el enlace desde un hallazgo (`findingDatosHref`).
- `lib/ads/datos-csv.ts` (nuevo, sin importaciones): CSV (punto y coma, coma decimal, BOM, fórmulas neutralizadas), cuota en
  texto corto y orden de la tabla de campañas.
- `lib/ads/datos-views.ts` (nuevo, `server-only`): lecturas agregadas en SQL por tenant y cuenta.
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/page.tsx` y `datos-ui.tsx` (nuevos): la pantalla, con el selector
  de periodo (enlaces y formulario GET), las cuatro vistas, el gráfico SVG propio y el botón «Descargar CSV».
- `app/(dashboard)/dashboard/ads/ads-tabs.tsx`: sub-pestaña «Datos» entre Resumen y Términos.
- `lib/ads/views.ts`: `FindingView.datosHref`. `finding-card.tsx`: enlace «Ver estos datos». `hallazgos/[findingId]/page.tsx`:
  botón «Ver estos datos» en la cabecera (también en un diagnóstico en sombra: los 14 días que acaban en su fecha).
- `tests/ads-datos.test.ts` (nuevo, 22 pruebas) y medida de la pestaña en `tests/ads-carga.test.ts`.
- Mapa Visual: nodo `ads-vista-datos` en `lib/ads/process-map.ts`; `node scripts/check-architecture-map.js` pasa.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora «Datos»».

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Sin acciones de servidor**: todo el estado va en la URL (enlazable) y el CSV se arma en el navegador con la tabla
  visible. Así no hay endpoint nuevo que proteger.
- **«Últimos N días» acaban ayer**, como en Google Ads; con fechas a mano se puede incluir hoy, marcado «en curso». Por
  defecto, 14 días (lo mismo que el enlace sin fechas de un hallazgo).
- **Cuota solo de las campañas de Búsqueda**, ponderada por elegibles con `windowShare`: las de otros tipos no tienen cuota y,
  metidas en la cuenta, bajarían la cobertura por debajo del 80 % y la cifra desaparecería. Por eso la cuota se lee a nivel
  campaña-día (solo tres campos de `ext`); el resto se suma en SQL.
- **Un día confirmado sin filas es 0**; sin fila de cobertura y sin filas, «sin datos». A medias o sin confirmar: sus cifras
  con la marca. Por acción, la celda es 0 si el día tiene cifra.
- **Por horas**: hasta la última hora buena (última descarga del latido de ese día − 2 h) una hora sin filas es 0; después,
  «—». Se enseña al lado el total de la descarga diaria para ver lo que el latido no vio.
- **Acción secundaria**: se enseña «Todas las conversiones» (con «Conversiones» saldría siempre 0).
- **Gráfico propio** con la convención del de Rendimiento, no importado de él (es otro módulo: la barrera de arquitectura no
  deja que un módulo importe a otro).
- **Sin escenario nuevo en `lib/ads/sim.ts`**: añadir una acción importada o subida cambiaría conversiones de los escenarios
  existentes (medición rota, llamadas a cero). El aviso de retraso se prueba con funciones puras y valores a mano.
- **Revisor de código**: aprobado sin graves ni importantes; se arreglaron 4 de sus 5 menores (fechas imposibles como
  31 de febrero, el formulario convertía «últimos 14 días» en un rango fijo, hora de la última descarga leída en UTC, acciones
  sin ficha dadas por secundarias, diferencia de cuota con «menos del 10 %»).

## Qué verificar manualmente
- Cuenta → pestaña «Datos»: cambiar entre 7, 14, 30 y 90 días, poner fechas a mano, quitar la comparación y elegir una
  campaña; la URL cambia y se puede copiar.
- Por días: totales y diferencias, filas marcadas (festivo, incompleto, sin datos, hoy en curso, cambios), el gráfico (botones
  de cifra, ratón y flechas) y «Descargar CSV» (abrirlo en Excel: acentos y decimales bien).
- Por campaña: ordenar por columnas y pulsar un nombre (lleva a sus días).
- Por acción: principal o secundaria y el aviso de retraso si alguna es importada o subida.
- Por horas: hoy (tras unos latidos) y un día anterior a seguir la cuenta (debe explicar por qué no hay).
- Desde Hoy, «Ver estos datos» en una tarjeta y en la pantalla Hallazgo: abre la pestaña con las fechas y la campaña.

## Pendientes detectados
- `totalsOf` suma días ya redondeados (céntimos en 400 días como mucho; menor del revisor, no arreglado).
- La pestaña no enseña la «foto» de cuota de Google para la ventana (`ads_campaign_share`): solo la agregada de los días,
  porque la foto es de 7 o 30 días fijos y no casa con un periodo libre.
- Con la primera cuenta real: comprobar que `change_at_local` y la cobertura dan las marcas esperadas.

## Pruebas
- `tests/ads-datos.test.ts`: 22 de 22 (21 en la batería completa, antes del arreglo del revisor) (puras con valores a mano y lecturas con la base en modo simulado).
- Batería `tests/ads*.test.ts` + seguridad + auditoría + guardas: 37 archivos, 812 pruebas pasadas (11 pendientes «todo»);
  tras los arreglos del revisor, de nuevo `ads-datos`, `ads-hallazgos`, auditoría y guardas: 98 de 98. `tsc` sin errores.
- Carga (25 cuentas, 13 meses): Datos 90 días con comparación, mediana 7 ms; 400 días, 10 ms; por campaña con 400 días,
  10 ms; por acción con 90 días, 11 ms (objetivo: menos de 800 ms).

## Segunda vuelta: revisión de Fable (commit 73eee4a4)
Fable: «desplegable tras 3 arreglos». Hechos los tres y lo primero de «después»:
1. **Cambios** (`lib/ads/datos-views.ts`, `datos/page.tsx`): se quitó el filtro a agencia y cliente. Los cambios de Google,
   de una herramienta (reglas, scripts, la API, también nuestra pausa por landing caída) y de autor desconocido marcan el día
   con su etiqueta (`CHANGE_ACTOR_LABEL`); antes todo lo que no era «cliente» salía como «de la agencia».
2. **«Ver estos datos»** (`findingDatosHref`, `lib/ads/views.ts`): se pasa el día de `lastSeenAt` como ancla; sin fechas en
   la evidencia, los 14 días que acaban ese día (no hoy). Reglas por horas → «Por horas» en ese día; conversiones a cero →
   «Por acción de conversión».
3. **Comparación** (`compareTotals`): con días «sin datos» o «en curso» en cualquiera de los dos lados, gasto, impresiones,
   clics y conversiones salen sin diferencia («sin diferencia: hay días sin datos o en curso»); CTR, CPC, CPL, tasa de
   conversión y cuotas conservan la suya.
4. **Perdida por presupuesto y por ranking** (Búsqueda, ponderadas por elegibles) en días, campaña, totales, gráfico y CSV.
5. **Tasa de conversión** (conversiones ÷ clics, sobre lo sumado) en días, campaña, totales, gráfico y CSV.

Decisión: los días «a medias» o «sin confirmar» no callan la diferencia (tienen cifras y su marca lo dice); solo los
«sin datos» y «en curso», como pidió Fable. El ancla usa la hora de Madrid (la de las vistas de hallazgos), no la de cada
cuenta: con cuentas en otra zona podría desviarse un día.

Pruebas de esta vuelta: `tests/ads-datos.test.ts` 27 de 27 (una por punto: cinco autores con la base, enlace anclado,
por horas y por acción, comparación con hoy en curso y sin datos, pérdidas y tasa con valores a mano). Batería del brief en
serie: 37 archivos, 818 pruebas pasadas (11 «todo»); `tsc` sin errores; Mapa Visual actualizado y la comprobación pasa.
Carga: Datos 90 días 8 ms, 400 días 10 ms, por campaña 11 ms, por acción 6 ms (medianas).
