# Google Ads · tanda 4: bloqueantes de Fable (B1-B3), restos de integración y F1
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda4  
**Commit:** 989b4984

Arreglos de la revisión de Fable de la tanda 4 (`docs/ads/REVISION-FABLE-TANDA4.md`): solo pantallas y textos. Nada de
reglas, avisos, cupo ni esquema. **Las claves que se envían al servidor no cambian** (`encargar` sigue siendo `encargar`).

## Qué se construyó
- `lib/ads/hoy-cartera.ts`:
  - `todayHeadline` acepta `mine` y `blindRules` (B1, B2). Con «Solo lo mío» nunca sale en verde y los textos hablan de
    lo tuyo («1 urgente tuyo…», «Nada urgente tuyo…», «Nada tuyo pendiente hoy. Estás viendo solo lo tuyo: puede haber
    hallazgos de otras personas.»). Con vencidos, «Empieza por lo vencido (N): ya pasó su fecha» en vez de «Lo demás
    puede esperar». Con reglas «no comprobado» en alguna cuenta, el verde dice «En N cuentas alguna regla quedó sin
    comprobar» en vez de «todas las cuentas comprobadas».
  - B3: explicaciones de «Ya está arreglado» y «Lo arreglo yo» con el plazo de 2 días y la vuelta como vencido;
    «Encargar» pasa a «Crear tarea…» con la explicación real (tarea en ClickUp para el equipo, 7 días sin fecha, sin
    cliente vinculado solo se anota).
- `app/(dashboard)/dashboard/ads/page.tsx` (Hoy): pasa `mine` y `blindRules`; con «Solo lo mío» las tareas por aprobar no
  cuentan ni se pintan (son de todos); quitados los botones Cartera / Leads y medición / Ajustes (duplicaban las
  pestañas); el resumen plegado se pone en ámbar también con reglas sin comprobar.
- `finding-card.tsx`: «Más» → «Otra respuesta».
- `task-proposals.tsx`: sin el `id="tareas"` duplicado (lo pone la banda de Hoy).
- `cartera/page.tsx`: sin «Volver a Hoy» (duplicaba la pestaña).
- `cuentas/[accountId]/page.tsx` (ficha):
  - frescura con `dataFreshness` (misma fuente, `metricas`, y mismo formato que Hoy y Cartera);
  - F1: «Abrir Google Ads» y el número copiable en la cabecera, con `adsDeepLink` (salvo cuentas simuladas).
- `components/app-shell/nav.ts`: migas `terminos`, `planificacion`, `mes`, `acuerdo`, `leads`, `aprendizaje` (comprobado:
  esas rutas solo existen en Ads).
- `lib/ads/process-map.ts`: Mapa Visual al día («Otra respuesta», «Crear tarea…», cabecera de la ficha).
- Documentación: `docs/ads/DISENO-TECNICO-ADS.md` (U17) y `docs/sessions/2026-11-29-16-ads-t4-ficha.md` ya no dicen que
  las pruebas `pantallas-*` cuenten la redirección en streaming como «ok»: resuelto en `49506f29` y `9fdb03ad`
  (`streamedNavigation`).
- `tests/ads-hoy-cartera.test.ts`: 7 pruebas nuevas (B1 ×3, B2 ×2, B3 ×2); `tests/ads-ficha.test.ts`: frescura con `dataFreshness` y F1.

## Pruebas
- En serie: `tests/ads*`, `seguridad`, `arquitectura-guardrails` y `pantallas*`: 26 archivos, 593 pruebas (11 por hacer). `ads-auditoria` y `ads-terminos` fallaron una vez cada uno en vueltas distintas y pasan solos (intermitentes por la base compartida). tsc sin errores. `node scripts/check-architecture-map.js`: OK (Mapa Visual actualizado).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Tono con reglas ciegas (B2.3):** se queda en verde con el texto honesto. Fable lo dejaba condicionado a que «el lead
  no llega al cliente» salga «no comprobado» en toda cuenta sin CRM; el Mapa Visual (`process-map.ts`, regla
  `lead_no_llega`) lo confirma: «Sin CRM … «no comprobado»». Pasarlo a ámbar dejaría Hoy en ámbar perpetuo.
- **Tareas con «Solo lo mío» (B1.5):** se ocultan (la opción más simple de Fable), no se re-titulan.
- T6 («fuentes de datos propias») y `RESPONSE_LABEL.encargar` del historial no se tocan: fuera del encargo (5C).

## Qué verificar manualmente
- Hoy con «Solo lo mío» y sin nada tuyo: cabecera en ámbar, sin «todas las cuentas», sin banda de tareas.
- Tarjeta: «Otra respuesta» despliega «Crear tarea…» con su explicación; pulsarlo sigue creando la tarea.
- Ficha de una cuenta real: «Abrir Google Ads» y «Copiar número» en la cabecera; en simuladas no salen.
- Migas de Términos, Planificación, Mes e informe, Acuerdo, Leads y Aprendizaje traducidas.

## Pendientes detectados
- Lo de 5C y 6 de la revisión de Fable (T2-T7, F2-F10, G7) sigue pendiente.
