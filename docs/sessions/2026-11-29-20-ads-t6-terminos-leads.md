# Google Ads · tanda 6, lotes 6A «Términos y Leads» y 6C «Auditoría y carga»
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t6-terminos-leads (desde `fbeb28e0`)  
**Commit:** `22e87578` (arreglos del revisor; antes `c278330f`, `12f2fffb`, `2e9a42f8`, `c82da22f`)

## Qué se construyó

**6A · Lote de términos (U13, G6)**
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/page.tsx`: «Aplicar» pasa junto a la lista para pegar.
- `.../terminos/term-batch.tsx`: orden de trabajo (propuestas → lista para pegar y «Aplicar» → sin propuesta →
  fragmentos → listas → estado plegado); «Aprobar el grupo» fuera del `<summary>`; confirmación en los grupos del juez y
  con frases R2; «Deshacer (10 s)» tras aprobar un grupo; «Marcar como pegadas a mano…»; tabla de fragmentos ordenable.
- `.../terminos/apply-section.tsx`: la confirmación de «Aplicar» enseña campaña por campaña lo que se escribe.
- `lib/ads/terms.ts` (`markPastedByHand`), `lib/ads/actions.ts` (`markAdsTermsPastedAction`, `approveAdsTermGroupAction`
  devuelve los ids), `lib/ads/term-store.ts` (`termTotals`, `convertingTerms`), `lib/ads/term-views.ts` (fragmentos y
  desglose), `lib/ads/term-fragments.ts` y `lib/ads/fragment-sort.ts` (nuevos, puros).

**6A · Leads (U15, U22, U23, U28, U32, «SIMULADO»)**
- `app/(dashboard)/dashboard/ads/leads/leads-overview.tsx`: clientes y saneamiento arriba, línea de estado de la consulta
  legal, administración plegada, columna «Leads del CRM», aviso «SIMULADO», mensajes junto a su botón.
- `.../leads/[clientId]/client-leads.tsx`: motivo junto al botón (`NoteAsk`), mensajes en su sitio, lista con «Guardar
  marcas» / «Cerrar la lista (quedan N sin marcar)», «Descartar» con confirmación, «Copiado», CRM al día, «SIMULADO».
- `.../leads/leads-ui.tsx`: `FlashAt`, `NoteAsk`, `SimBanner`, `CrmLine`; el plan de saneamiento con el mensaje en su fila.
- `lib/ads/lead-store.ts` (`confirmListMarks` con `close`), `lib/ads/lead-actions.ts`, `lib/ads/lead-views.ts` (marca
  guardada por contacto, `simulated`, `crm`, y el arreglo del árbitro mensual), `lib/ads/lead-freshness.ts` y
  `lib/ads/lead-list-marks.ts` (nuevos, puros).

**6C · Auditoría y carga (G6, R10, R11)**
- `lib/ads/audit-queries.ts`: 5 consultas aisladas (negativas de campaña, listas, sus negativas, enlaces de sitio de cuenta
  y de campaña) y sus traductores; `normKw`.
- `lib/ads/audit-rules.ts`: controles `negativas_bloquean` y `enlaces_sitio`, `negativeHits`, `negativeConflicts`,
  `sitelinkStep`; grupos de datos `negativas` (7 días) y `enlaces_sitio` (1 día).
- `lib/ads/audit.ts`: los dos grupos (con GET a las páginas de los enlaces, 15 por pasada), términos que convirtieron en la
  entrada de la auditoría y la vigilancia que añade controles nuevos (`lib/ads/audit-store.ts` `addItems`).
- `lib/ads/audit-labels.ts`, `lib/ads/queries.ts`, `lib/ads/compat.ts` (sonda).
- `lib/ads/sim.ts`: escenarios (Abogados, negativa que bloquea; Fontanería, enlace roto) y modo de carga apagado por defecto.
- `lib/ads/store.ts` (`purgePolicyDays`), `lib/ads/avisos-store.ts` (`purgeDeliveries`), `lib/ads/register.ts`
  (`registerRetention`).
- `tests/ads-t6-terminos-leads.test.ts` (nuevo), `tests/ads-carga.test.ts` (nuevo), `tests/ads-auditoria.test.ts` (20
  controles y los dos escenarios), `tests/seguridad.test.ts` (acción nueva).
- `lib/ads/process-map.ts` (Mapa Visual: auditoría, lote de términos, lista y pantallas de leads, nodo «Carga con 25
  cuentas y purga») y `docs/ads/DISENO-TECNICO-ADS.md` (apartado «Mejora U13 U15 U22 U23 U28 U32 G6 R10 R11»).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Pegadas a mano sin columna nueva.** Se usa `applied_at` con `applied_event = a_mano:<usuario>` y
  `applied_by_email = «a mano (nombre)»`: así el lote se cierra igual que con el historial, no se vuelve a proponer y no
  hace falta migración. Alternativas descartadas: columna propia (migración para el mismo efecto) y no hacer nada (el
  lote se quedaba abierto para siempre). Solo anota: nada escribe en Google Ads.
- **Enlaces de sitio comprobados dentro de la auditoría, no en las páginas de destino.** Meterlos en `ads_landing_urls`
  habría podido disparar el hallazgo «página caída» y la pausa de emergencia (paquete C) por un enlace de sitio: no. La
  comprobación vive en el dato de la auditoría, con su propio arrastre de fallos (404/410 a la primera; 5xx y red, dos
  fallos a 10 minutos o más; 401/403/429 «no comprobable») y `safeFetcher` (solo direcciones públicas). «Bien» solo si
  respondieron todas; si queda alguna sin comprobar, «no comprobado» con el recuento (revisor).
- **Negativas de las listas enlazadas, por trozos de 4 listas.** Si un trozo llega a 20.000 filas, el grupo falla y el
  control dice «no comprobado» (cero frente a sin dato; revisor).
- **Negativas: comprobación aproximada.** Exacta, frase y amplia sin variantes cercanas y sin negativas de grupo: lo dice
  el control. Una exacta igual a una palabra clave de frase o amplia cuenta como bloqueo (el revisor lo marcó como menor;
  queda así y la nota del control dice que es aproximado; se puede rebajar a «por confirmar»).
- **Modo de carga en el simulador** (apagado por defecto, ids propios) en vez de datos sembrados a mano: usa la descarga y
  las reglas de verdad. Las cuentas y escenarios de siempre no cambian.
- **Sin salida temprana en `runAdsAlerts`** (R10): medido, el bucle cuesta 1-2 ms con 25 cuentas; no compensa tocar
  `alerts.ts`. Ojo: en el proceso de pruebas el directorio real del equipo no está conectado.
- **U32 en la ficha de la cuenta no se toca**: el bloque «Leads del CRM» vive en `signals-section.tsx`, de otro lote en
  paralelo. La función pura `crmFreshness` queda lista para usarla allí.
- **Una marca ya guardada no se puede devolver a «Sin marcar»** desde la lista (el servidor la conservaría y la pantalla
  mentiría; revisor). Se cambia de etapa o desde la tabla de leads.
- **Arreglo fuera de lo pedido:** el árbitro mensual de `lead-views.ts` usaba un `Date` suelto en `sql```, que con
  postgres 3.4.9 tumbaba la página de leads de cualquier cliente con la calidad activada. Lo destapó la prueba de U22.

**Pruebas.** `tsc` limpio. `tests/ads*.test.ts`, `seguridad`, `auditoria` y `arquitectura-guardrails` en serie: 32
archivos, 701 pruebas pasadas (11 «todo»). `tests/ads-t6-terminos-leads.test.ts`: 20 pruebas. Mapa Visual:
`node scripts/check-architecture-map.js` OK.

**Prueba de carga (25 cuentas, 13 meses, 19.819 filas diarias de campaña), segunda pasada:** descarga completa 39,5 s;
evaluación de las 25 cuentas 1,6 s (mediana 56 ms, la peor 177 ms; límites de la prueba 30 s por cuenta y 5 min la
agencia); `evaluateAll` 1,4 s; Hoy 45 ms, Cartera 100 ms, ficha 68 ms (límite 800 ms); bucle de avisos 1 ms. En la
primera pasada, con otras pruebas a la vez en el contenedor, las cifras fueron del doble (descarga 80 s, Cartera 202 ms).

**Revisor de código:** «aprobar con cambios», sin graves. Arreglados los tres importantes (negativas de listas cortadas
en 20.000, «bien» en enlaces con páginas sin comprobar, marca guardada que no se podía quitar) y tres menores
(«Deshacer» que revertía lo sacado después, purga de entregas de hallazgos abiertos, plazo de 90 s para las páginas).

## Qué verificar manualmente
- Lote de términos de una cuenta simulada: el orden nuevo; aprobar «Según el juez (IA)» pide confirmación y deja
  «Deshacer (10 s)»; «Marcar como pegadas a mano…» deja las aprobadas como «aplicada … · a mano (tu nombre)» y no cambia
  nada en Google Ads; «Aplicar…» enseña el desglose por campaña antes de escribir; la tabla de fragmentos se ordena y
  «No ofrece» añade a la lista.
- Leads y medición: arriba clientes y saneamiento; «Configuración (administración)» plegada; en modo simulado, el aviso.
- Leads de un cliente con los leads activados: abrir la página (antes fallaba por el árbitro mensual), «No sensible…» pide
  el motivo al lado, «Guardar marcas» deja la lista abierta con lo guardado, «Cerrar la lista (quedan N sin marcar)».
- Ficha de una cuenta simulada → auditoría: Abogados «Negativas que bloquean lo que funciona» a corregir; Fontanería
  «Enlaces de sitio rotos» a corregir con «Ofertas de verano» (404).
- Con la cuenta real: que Google acepte las 5 consultas nuevas (la sonda las prueba) y que la petición a las webs de los
  clientes no la bloquee un cortafuegos (saldría «no comprobable»).

## Pendientes detectados
- `signals-section.tsx` (otro lote): usar `crmFreshness` en «Leads del CRM» de la ficha (U32 allí).
- Las 5 consultas GAQL nuevas están sin verificar en la v26: la sonda las prueba el día de la cuenta real.
- El cruce de negativas incluye términos de PMax, cuyas negativas no funcionan igual que en Búsqueda (menor).
- Tras «Guardar respuesta» de la lista semanal, la propuesta de marcas aparece al recargar (patrón anterior).
- La comprobación de páginas no recibe la señal de cancelación del trabajo (tiene su propio plazo de 90 s).
- «N términos que cubre» sigue cortando a 30 sin decirlo (P3, no estaba en este lote).
- Plazo de descarga de los formularios de Google (30 días, sin verificar): vive en `signals-section.tsx`, otro lote.
