# Google Ads: recomendaciones de Google, canales de Máximo rendimiento y prueba de competidores
**Fecha:** 2026-12-04  
**Rama:** feature/ads-rediseno  
**Commit:** 85e053b5

Enric había pedido (4 dic, madrugada) tres cosas «con consultas nuevas a Google»: competidores (informe de subastas),
recomendaciones de Google con su puntuación de optimización, y reparto de canales de Máximo rendimiento. Al mirar lo que ya
se descargaba, el alcance cambió: dos no necesitan consulta nueva y la tercera hay que preguntársela a Google.

## Qué se construyó
- `lib/ads/resumen-panel.ts`: dos lecturas nuevas, aisladas y filtradas por tenant y cuenta. `recommendations()` lee la fuente
  semanal `recomendaciones` de `ads_audit_data`; `pmax()` suma `ads_daily_segment` de las campañas de Máximo rendimiento.
- `lib/ads/resumen-panel-rules.ts`: reglas puras `recommendationsCard`, `recLabel` (tipos de recomendación en castellano) y
  `pmaxChannels` (reparto por red, «varias redes», redes sin reconocer).
- `lib/ads/audit-rules.ts`: `recGroup` y `PMAX_MIXED_SHARE` salen a exportados para que el control de auditoría y la tarjeta
  usen el mismo criterio. Los dos controles dan el mismo resultado que antes (comprobado por el revisor).
- `cuentas/[accountId]/resumen-panel.tsx`: tarjeta «Recomendaciones de Google» (columna «Salud de la cuenta», tras la
  auditoría) y «Canales de Máximo rendimiento» (bloque «Por dispositivo y red», a todo el ancho).
- `lib/ads/queries.ts`, `lib/ads/detail-queries.ts` y `lib/ads/compat.ts`: consulta de prueba `detail_auction_insights`, solo
  en la sonda de compatibilidad.
- `tests/ads-subastas-sonda.test.ts` (nuevo), `tests/ads-resumen-panel.test.ts` y `tests/ads-ux-vistas.test.ts`.
- `docs/ads/REFERENCIA-PANEL-2026-12-04.md` y `docs/ESTADO.md` §6.105, cabecera y cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **No hacer consultas nuevas para recomendaciones ni para canales de Máximo rendimiento.** Alternativas: (a) consultas
  nuevas y tablas propias; (b) usar lo que ya se guarda; (c) no hacer nada. Se elige (b): los datos ya están (fuente
  `recomendaciones` de la auditoría, cada 7 días; `ads_daily_segment`, a diario), no gasta cupo de la API ni necesita
  migración, y se puede ampliar después. Se pierde: el impacto estimado de cada recomendación (no se descarga) y que la
  foto de recomendaciones es semanal, no diaria. Decisión de pantalla, reversible: sin la auditoría del protocolo.
- **Competidores: preguntar a Google antes de decidir.** La investigación de noviembre concluyó que el informe de subastas
  no está disponible por la API, pero no se había probado con la cuenta real. Se añade la consulta a la sonda (1 operación
  por pasada, 2 si pasa sin filas), no crítica y sin uso en la descarga diaria. Las alternativas si Google la rechaza
  (informe programado de la interfaz importado cada semana; anuncios de los resultados de búsqueda con DataForSEO, que es un
  servicio de pago; señales propias de cuota perdida por ranking, que ya existen) son decisión de Enric.
- Del subagente que escribió las tarjetas: descarga fallida de recomendaciones = «no comprobado» aunque quede un dato
  anterior; barra del nivel de optimización neutra, con la frase «mide cuánto se siguen las recomendaciones de Google, no si
  la cuenta va bien» siempre a la vista; aviso si la foto tiene más de 10 días; «varias redes» se mide sobre todas las
  campañas de Máximo rendimiento juntas (el control de auditoría lo mide por campaña); una cuenta sin Máximo rendimiento
  solo lleva una línea de texto; `GOOGLE_TV` sale como red sin reconocer en la tarjeta (la auditoría la cuenta como vídeo).

**Revisor de código:** aprobado con cambios, solo hallazgos bajos. Arreglado: el porcentaje de «varias redes» ya no se
redondea al alza (un 99,6 % no dice «todo el gasto»); prueba que fija que la consulta de subastas no entra en la descarga.
Sin arreglar, apuntado abajo.

**Mapa Visual:** `node scripts/check-architecture-map.js` pasa (el mapa no describe las tarjetas del panel una a una, no hubo
que cambiarlo). Batería completa antes de los arreglos del revisor: 143 archivos, 1.988 pruebas bien; después, las 94 de los
cinco archivos afectados y tipos.

## Qué verificar manualmente
- Resumen de una cuenta: la tarjeta «Recomendaciones de Google» (porcentaje, tres grupos, fecha de la foto) y, en una cuenta
  con Máximo rendimiento, «Canales de Máximo rendimiento». Nada de esto se ha visto en un navegador.
- **Pasar la sonda** (Google Ads → Ajustes → compatibilidad) con la cuenta real y mirar el resultado de
  `detail_auction_insights`. Si sale rechazada es lo esperado, no una avería: se verá en rojo como «falla» y en el día cero
  como «aislada que falla».
- Que los nombres en castellano de las recomendaciones se entiendan (son propios, no los de la interfaz de Google Ads).

## Pendientes detectados
- Decidir qué hacer con los competidores según lo que diga la sonda (Enric).
- La consulta de subastas, si Google la rechaza, contará como «falla» en la sonda para siempre: marcarla como informativa o
  quitarla una vez sabida la respuesta.
- El reparto de canales con filas reales solo está cubierto por pruebas de reglas y de pintado: la base local no tenía filas
  de Máximo rendimiento por red.
- Canales de Máximo rendimiento sin datos del periodo porque el detalle empezó después: la frase principal dice «no tienen
  gasto ni impresiones» y la nota de cobertura lo aclara debajo; mejor decir «aún sin descargar» directamente.
- En el reparto, «Varias redes» sale como tramo y además en una nota (duplicado, cosmético).
- Alinear `GOOGLE_TV` entre la tarjeta y la auditoría (falta su rótulo en `lib/ads/why-dims.ts`).
