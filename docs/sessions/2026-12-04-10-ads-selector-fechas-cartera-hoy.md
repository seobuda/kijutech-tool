# Google Ads: selector de fechas común, y Cartera y Hoy con el lenguaje del panel
**Fecha:** 2026-12-04  
**Rama:** feature/ads-rediseno  
**Commit:** 9d248770

Pedido de Enric al revisar el panel de la cuenta: (1) falta un selector de fechas (últimos 7 días, últimos 30, mes pasado o
personalizado) «en todos los apartados que muestren datos»; (2) la portada de Google Ads y la Cartera no se habían
mejorado: llevar a ellas la estructura del panel de la cuenta.

## Qué se construyó

**Selector de fechas (commits 37e79a68 y 0e8d787d)**
- `lib/ads/periodo.ts` (nuevo, puro): qué viaja en la URL (`p`, `desde`, `hasta`, `comparar`), limpieza de lo que llega de
  `searchParams`, enlaces con periodo (`withPeriod`) y rótulos.
- `lib/ads/datos.ts`: `parsePeriod` entiende `p=mes` y `p=mes_pasado`; el periodo lleva su clave (`key`); `monthRange`.
- `app/(dashboard)/dashboard/ads/_ui/period-picker.tsx` (nuevo, cliente): el selector. Solo cambia la URL y conserva los
  demás parámetros de la pantalla.
- `lib/ads/why-data.ts`: `whyData` acepta un mes o fechas a mano; un periodo entero dentro de los 2 últimos días se marca
  `tooRecent` en vez de explicar otro día.
- `lib/ads/perf-views.ts`: `perfView` acepta el periodo del selector (antes solo 7, 14, 30 o 90 días).
- `lib/ads/resumen-panel.ts`, `lib/ads/resumen-panel-rules.ts` y `cuentas/[accountId]/resumen-panel.tsx`: las tarjetas que
  dependen de un periodo usan el elegido y lo nombran en sus textos; sin periodo, los 30 días y los textos de antes.
- `cuentas/[accountId]/page.tsx` y `resumen-top.tsx`: el Resumen lee el periodo de la URL y pinta el selector arriba.
- `cuentas/[accountId]/rendimiento/page.tsx`, `datos/page.tsx` y `porque/page.tsx`: cambian su selector propio por el común.
  En Datos, el formulario plegado queda solo para cambiar de campaña.
- `ads-tabs.tsx`: las pestañas Resumen, Rendimiento y Datos llevan el periodo elegido.
- `tests/ads-periodo.test.ts` (nuevo) y ajustes en `tests/ads-resumen-panel.test.ts`.

**Cartera y Hoy (commits 4a453104 y 9d248770; construido por un subagente con Fable, revisado después)**
- `lib/ads/cartera-periodo.ts` (nuevo, servidor): cifras de toda la cartera en el periodo y el anterior con dos consultas
  agrupadas, filtradas por tenant.
- `lib/ads/cartera-rules.ts` (nuevo, puro): cifras por cuenta, totales por moneda, serie diaria, quién cambió más, salud y ritmo.
- `cartera/cartera-panel.tsx` (nuevo): «Panel de la cartera» (tira de 8 cifras por moneda y tarjetas de salud, cambios y ritmo).
- `cartera/page.tsx` y `cartera/cartera-table.tsx`: selector de fechas; la tabla separa «Cifras del periodo» de «Estado de
  hoy», añade impresiones, clics, CTR y CPC medio y una fila de totales por moneda.
- `hoy-franja.tsx` (nuevo) y `ads/page.tsx`: el bloque de texto de Hoy pasa a una franja con el titular y cuatro tarjetas.
- `_ui/health-split.tsx` y `_ui/figure-row.tsx` (nuevos): piezas comunes de Cartera y Hoy.
- `lib/ads/hoy-cartera.ts`: claves de orden nuevas (`impr`, `clicks`, `ctr`, `cpc`).
- `lib/ads/process-map.ts`: descripción del nodo de pantallas al día (Mapa Visual).
- `tests/ads-cartera-periodo.test.ts` (nuevo), `tests/ads-cartera-salud.test.ts` y `tests/ads-ux-vistas.test.ts`.
- `docs/ESTADO.md` §6.104, cabecera y cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
Son decisiones de pantalla, reversibles: se tomaron con el criterio de siempre, sin la auditoría del protocolo de decisión.
- **El periodo anterior es siempre «la misma duración justo antes»**, también con «mes pasado» (noviembre frente a los 30
  días anteriores, no frente a octubre entero). Es lo que ya hacía Datos y lo que hace Google Ads con «periodo anterior».
- **Sin periodo en la URL cada pantalla abre con el suyo de siempre** (30 días; Datos, 14). No se ha unificado el de Datos
  para no cambiar un comportamiento que Eury ya conoce; si Enric lo prefiere, es una línea.
- **Términos no lleva selector** (trabaja por lotes semanales); los términos por fechas están en Rendimiento. Tampoco
  Revisión, Planificación, «Mes e informe» ni Hoy.
- **El Resumen y «¿por qué?» siempre comparan**: un `comparar=0` heredado de Datos no apaga sus tarjetas.
- **«¿por qué?» con un mes o fechas a mano** respeta las fechas y solo recorta los 2 últimos días si las pisan; con «últimos
  N días» corre la ventana como antes. Periodo entero dentro de esos 2 días: «demasiado reciente» (hallazgo del revisor).
- **«Cambios en la cuenta» con periodo elegido** cuenta los días del periodo en la hora de la cuenta (sin hoy); sin periodo,
  los últimos 30 días hasta ahora. Puede dar una cifra distinta al pulsar «30 días» (el revisor lo dio por aceptable).
- **Cartera** (del subagente): una tira por moneda; cuenta sin filas y con días sin cobertura = sin cifra, no 0; el total no
  se compara si alguna cuenta tiene días sin datos; «qué cuentas han cambiado más» ordena por unidades de conversión;
  octava tarjeta «Tasa de conversión»; «Gasto del mes» y «ayer» pasan a líneas dentro de «Ritmo del mes» y «Conv. 7 días»
  deja de ser columna; las claves de orden `spent`, `cpl` y `conv7` siguen valiendo pero ordenan por las cifras del periodo.
- **Hoy** llama además a `portfolioView` para la salud de la cartera, en paralelo y aislada.

**Revisor de código** (dos pasadas, ningún hallazgo crítico ni alto). Arreglado: periodo demasiado reciente en «¿por qué?»;
el total de la tabla avisa si es parcial; las cuentas sin cifra van siempre al final al ordenar; el enlace a Datos de
«¿por qué?» con periodo demasiado reciente. Sin arreglar, apuntado abajo: zona horaria y carga de Hoy.

**Mapa Visual:** actualizado (`lib/ads/process-map.ts`) y `node scripts/check-architecture-map.js` pasa. Batería completa:
143 archivos, 1.984 pruebas bien (antes de los arreglos del revisor; después, las 111 de los cinco archivos afectados y tipos).

## Qué verificar manualmente
Nada de esto se ha visto en un navegador antes de desplegar.
- Resumen de una cuenta: cambiar a 7 días, mes pasado y unas fechas a mano; que cambien la tira de cifras, el gráfico y las
  tarjetas (palabras clave, campañas, dispositivos, cambios), y que auditoría, nivel de calidad y páginas de destino no.
- Pasar de Resumen a Rendimiento y a Datos: el periodo elegido se conserva.
- Datos: el selector nuevo, «No comparar» y el desplegable «Cambiar de campaña»; la vista «Por horas».
- «¿por qué?» con «este mes» a principios de mes: debe decir que es demasiado reciente.
- Cartera: selector, tira de cifras, las tres tarjetas, tabla con desplazamiento horizontal (es muy ancha) y fila de totales;
  buscar, filtrar y ordenar y después cambiar de periodo (el filtro debería conservarse).
- Hoy: que la franja de tarjetas diga lo mismo que decía el bloque de texto, y cuánto tarda en cargar.
- Todo a 390 px de ancho.

## Pendientes detectados
- **Zona horaria en Cartera y en «Últimos 7 días» de Hoy:** el «ayer» es el de Madrid. Una cuenta de una zona por detrás
  (América) saldría cada mañana con «falta 1 día» y dejaría el total de su moneda sin comparar. No desplaza cifras. No se ha
  comprobado si hay cuentas así; si las hay, acotar el final de cada cuenta a su propio «ayer».
- **Carga de Hoy sin medir:** repite lecturas de `todayView` al llamar a `portfolioView`. Si pesa, compartirlas o dar a Hoy
  una salud más ligera.
- Varias monedas en la Cartera: solo probado con datos unitarios (las cuentas de prueba son todas en euros).
- Sin prueba con base de datos del caso «demasiado reciente» de `whyData`.
- `lib/ads/brief-rules.ts` aún dice «los últimos 30 días» en su frase de «sin datos suficientes» aunque el periodo sea otro.
- El aviso «(30 d)» de las columnas de cuota de Rendimiento sigue siendo la foto de 30 días de Google con cualquier periodo.
