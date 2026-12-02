# Rediseño de Google Ads, tanda 1: guía, Fase 0 y Resumen nuevo
**Fecha:** 2026-12-02  
**Rama:** feature/ads-rediseno  
**Commit:** 1f3fce4e

Enric quiere que el módulo Google Ads sea «el experto que explica» para Eury, con el nivel de UX/UI de los referentes
(Optmyzr). Se recorrió Optmyzr con su prueba gratuita (solo mirando) y se aprobó el encargo: rediseño por etapas en una rama
propia, sin pedir OK dentro del bloque salvo líneas rojas. Documentos: dossier del módulo y «Optmyzr por dentro y propuesta»
(Claude Docs); guía técnica viva en `docs/ads/REDISENO-ADS.md`.

## Qué se construyó
- `docs/ads/REDISENO-ADS.md`: diagnóstico frente a la referencia, principios, sistema visual, componentes, plan; §9 con los
  cambios de la auditoría de Fable 5.2 (manda sobre lo anterior) y el nuevo orden de etapas E3-E9.
- `lib/ads/audit-queries.ts`: `audit_sitelinks_campaign` con `campaign.status` y `campaign_asset.status` en el SELECT (la
  v26 lo exige; visto con la sonda en la cuenta real).
- `lib/ads/metric-rules.ts`: qué es cada métrica, si se colorea (solo resultados), variación honesta (puntos en ratios, base
  mínima, ruido, días incompletos), tono frente al objetivo y por QS.
- `lib/ads/brief-rules.ts`: «En pocas palabras» por reglas (bien, mal, acción), sin IA.
- `app/(dashboard)/dashboard/ads/_ui/`: `MetricCard` + `MetricStrip`, `Sparkline`, `Panel` + `SectionLabel`, `PerfTable`
  (declarativa, CSV seguro; aún sin usar).
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-top.tsx` + `page.tsx`: parte superior nueva de la vista Estado.
- `estado-view.tsx`: fuera las 4 tarjetas antiguas; la medición, en una línea.
- Pruebas: `tests/ads-metric-rules.test.ts`, `tests/ads-brief-rules.test.ts`; `tests/ads-ficha.test.ts` actualizado.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Auditoría de Fable del diseño** (protocolo de decisión): con la guía inicial saldría un 6-7. Se adoptó: colorear solo
  resultados; diagnóstico neutro con lectura; ratios en puntos; ruido «dentro de lo normal»; reutilizar CSV seguro, cuotas con
  centinelas y estados del CPL; tabla declarativa; menos pestañas; «¿por qué?» en línea y no como pestaña; «Qué hacer» arriba;
  textos propios (no los de Optmyzr); datos nuevos como hechos diarios tipados; estados obligatorios por panel.
- **Primera tanda como añadido sobre lo que funciona:** la parte nueva va arriba de Estado; hallazgos, campañas y reglas siguen
  debajo hasta pasarlos al formato nuevo (E3 segunda parte).
- **Sin dependencias nuevas:** gráficos en SVG propio y el `DailyChart` de Datos reutilizado.
- **Revisor de código:** 6 correcciones aplicadas (sin dato ≠ sin gasto; no comparar con días incompletos en tarjetas y frases;
  cuotas con centinela; misma ventana para el CPL; texto sin «—»; aviso si fallan las cifras).

## Qué verificar manualmente
- Ficha de CentrosDym → Resumen: «En pocas palabras», la tira de 6 cifras (175 €, 19 conversiones, 9,22 € de CPL en los 30 días
  del 2 nov al 1 dic) y el día a día; en tema oscuro y en un portátil.
- Que una cuenta sin datos de 30 días enseña el aviso y no frases inventadas.
- Que las cifras de diagnóstico (CTR, cuota) no salen en verde o rojo; el CPL sí, frente al objetivo.

## Pendientes detectados
- E3 segunda parte: «Qué hacer» con el formato «Qué pasa · Por qué importa · Qué hacer · Dónde» y panel lateral.
- Prueba de humo de la ficha en el despliegue (las de pantallas no cubren rutas dinámicas).
- 16 consultas pasan pero sin filas en la cuenta real (cuenta pequeña): su lectura queda por comprobar.
- Mapa Visual: sin procesos ni tablas nuevas en esta tanda (la comprobación pasa); al añadir datos nuevos (E6) entrarán.
