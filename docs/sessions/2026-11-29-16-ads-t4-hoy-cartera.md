# Ads tanda 4, lote 4A: Hoy, Cartera y tarjeta
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t4-hoy (sale de 42a62cf2, integración de la tanda 3)  
**Commit:** a730aca0

## Qué se construyó
Puntos U6, U8, U9, U12 (Cartera), G4 y el P3 del resumen semanal de `docs/ads/REVISION-FABLE-29NOV.md`. Solo pantallas:
no cambia ninguna regla, aviso ni cupo.

- `lib/ads/hoy-cartera.ts` (nuevo, puro): orden y recuento de las bandas de Hoy, la línea de arriba, la línea de cobertura,
  fechas para la gestora («hoy 06:30»), la frescura de los datos, las respuestas de la tarjeta (3 + Más), los filtros de
  Cartera y las filas del resumen semanal por cuenta.
- `lib/ads/links.ts` (nuevo): único sitio que construye enlaces a Google Ads. Sin verificar: URL genérica, sin parámetros,
  `deep: false` y el número para comprobar arriba. En la cabecera, la lista de lo que hay que comprobar el día de la cuenta real.
- `lib/ads/views.ts`: `customerId` en cada hallazgo, `lastComplete` por fila de Cartera y `freshness` en Hoy y Cartera.
- `lib/ads/term-views.ts` y `lib/ads/diagnosis-views.ts`: usan `links.ts`. La pantalla Hallazgo ya no lleva `__e` ni
  `campaignId` (eran parámetros sin verificar).
- `lib/ads/revision-rules.ts`: `weeklyAccountText` (el texto de una cuenta), extraído de `weeklyLines` sin cambiar sus líneas.
- `app/(dashboard)/dashboard/ads/page.tsx` (Hoy): bloque de arriba con lo urgente, enlaces a cada banda, fecha de los datos y
  cobertura plegada; bandas en orden Urgente → Vencido → Por decidir → Tareas por aprobar → Lotes → Esperando → En
  seguimiento; lo técnico (descarga, MCC, cupo, responsable técnico) al final y solo para administración. Fuera la tabla
  «Descarga por cuenta».
- `finding-card.tsx`: tres respuestas a la vista y «Más» con las otras cinco y su explicación en texto; caso de oro solo en
  cerrados; «Abrir Google Ads» con «comprueba arriba que estás en …» y el número copiable; sin número del catálogo.
- `task-proposals.tsx`: enlace «ver el hallazgo» en cada propuesta.
- `cartera/cartera-table.tsx`: buscador, filtros rápidos con recuento, «Quitar filtros», estado vacío propio, primera columna
  fija y orden A-Z al primer clic en columnas de texto.
- `cartera/page.tsx`: «Datos completos hasta el … · última descarga …» bajo el título.
- `cartera/week-summary.tsx`: cada cuenta con su texto por identificador (antes casaba por prefijo del nombre).
- `lib/ads/process-map.ts`: nodo «Pantallas» actualizado. `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora U6 U8 U9 U12 G4 P3».
- `tests/ads-hoy-cartera.test.ts` (nuevo): 23 pruebas puras.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Pantalla Hallazgo sin `__e` ni `campaignId`.** No estaba en la lista de archivos, pero G4 pide un único sitio y no
  inventar parámetros. Pasa a usar `links.ts`; el enlace de cada campaña dice «busca «nombre»». Si `__e` funcionaba, se
  recupera el día de la verificación.
- **Rutas de vista** (`/aw/overview`, `/aw/campaigns`, `/aw/changehistory`) marcadas «por verificar». La de negativas ya se usaba.
- **Lo técnico de Hoy, solo para administración**, como pide U6. Un editor o un lector ve igualmente qué cuentas no están
  comprobadas en la línea de cobertura plegada.
- **Frescura**: el día completo más reciente entre las cuentas, más cuántas van atrasadas, para no afirmar «completos hasta
  el 28» de todas cuando alguna va por detrás.
- **Niveles en los filtros**: salen de los niveles que tienen las cuentas (en modo simulado no hay niveles, así que no hay chips).
- Sin escenarios nuevos en `sim.ts`: es presentación de datos que ya existen.

## Qué verificar manualmente
- Hoy en modo simulado: el bloque de arriba en rojo si hay urgentes, los enlaces a cada banda y la cobertura plegada con
  las cuentas sin comprobar.
- Con un usuario editor: no sale «Técnico»; con admin, sí, al final y abierto si hay fuentes caídas.
- La tarjeta: tres botones y «Más»; «Esperando al cliente…» pide fecha; «Posponer» desactivado con su motivo tras dos veces.
- Cartera: buscar «clinica» y un número con o sin guiones; combinar filtros; «Quitar filtros»; desplazar a la derecha con la
  columna «Cuenta» fija; la línea de frescura bajo el título.

## Pruebas, mapa y revisor
- `tests/ads*.test.ts` (24 archivos, con el nuevo), `tests/seguridad.test.ts` y `tests/arquitectura-guardrails.test.ts`, en
  serie: 563 pasan y 11 «todo». tsc sin errores. `node scripts/check-architecture-map.js`: OK (mapa actualizado).
- Revisor de código: aprobar con cambios, sin hallazgos graves. Arreglados: (1) la cabecera de Hoy salía en verde («nada
  pendiente») sin evaluación o con cuentas sin comprobar; ahora va en ámbar y dice cuántas no se pudieron comprobar;
  (2) quien no es admin no veía que hay fuentes propias sin datos; ahora hay una línea para todos («avisa a
  administración»); (7) sin enlace a Google Ads en cuentas simuladas. Sin arreglar (menores): frescura sin aviso de datos
  viejos; el aviso de modo sombra solo sale con la descarga encendida; con «Solo lo mío» las tareas por aprobar no se
  filtran (como antes); el contador del filtro se reanuncia al teclear.

## Pendientes detectados
- **G4, el día de la cuenta real**: seguir la lista de la cabecera de `lib/ads/links.ts`, poner `DEEP_LINK_VERIFIED = true`
  solo con los parámetros comprobados y cubrirlo con una prueba.
- La ficha (lote 4B) puede usar `freshness` y `lastComplete` de `portfolioView` para su U12.
- `process-map.ts` («Pantallas») y `views.ts` los puede tocar también el lote 4B: conflicto de fusión posible en una línea.
