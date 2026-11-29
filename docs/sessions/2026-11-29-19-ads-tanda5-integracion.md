# Google Ads: tanda 5 «La subasta explicada y la herramienta que aprende», con Fable 5.2 de consultor
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda5 (desde main e46ab8ed)  
**Commit:** 47429492

## Qué se construyó
Esta sesión fue de coordinación. Cada lote tiene su propio documento de sesión: `2026-11-29-18-ads-t5-utiles.md`,
`-18-ads-t5-cuota.md` y `-18-ads-idioma.md`.

- **Tres lotes en paralelo:** 5B, los avisos útiles (G7) y la calibración en tablas; 5A, la cuota y el profesor de subasta;
  5C, un solo idioma.
- **Integración `feature/ads-fable-tanda5`.** Hubo conflictos en el diario de migraciones, el esquema y el diseño.
  - El diario se reconstruyó por índice con un script que comprueba que `when` crece (0095 → 0096 → 0097). Si la 0097 se
    aplicara antes que la 0096, Drizzle se saltaría la 0096.
- **c8a9325f:** los nombres de respuesta del motor (cierre del aviso de Telegram, «Deshacer») pasan a los del glosario, y
  «encargo» pasa a «tarea». Se quitan los códigos APR de Aprendizaje y Ajustes.
- **37b5e37d:** la auditoría estática de seguridad marcó las dos acciones de umbral. Estaban protegidas, pero desde una función
  interna; ahora el guard se ve en cada acción. `tests/auditoria.test.ts` entra en el brief de las tandas.
- **Revisor de código:** aprobar con cambios. Su punto medio está resuelto en 89aefdf5: «Visto» en un aviso «Para que lo sepas»
  contaba como ruido en G7 y podía empujar a callar reglas buenas.
- **`docs/ads/REVISION-FABLE-TANDA5.md`:** aprobada con un bloqueante, B1, resuelto en 47429492. En modo simulado, aprobar una
  propuesta cambiaba los umbrales reales de la agencia. R1-R5 quedan para la tanda 6.0.
- **Documentación:** `docs/ESTADO.md` §6.87, cabecera, §10 (diario 0096 y 0097), §16 y §18. Mapa Visual actualizado por los
  lotes; `check-architecture-map` pasa.

## Migraciones aplicadas
- **`0096_ads_avisos_utiles.sql`:** aditiva. Crea `ads_calibration_runs`, `ads_calibration_marks` y `ads_threshold_decisions`, y
  copia la calibración y las marcas de `ads_settings.state` con `ON CONFLICT DO NOTHING`, sin borrarlas. Diario: idx 96,
  `when` 1799600000000.
- **`0097_ads_cuota_campana.sql`:** aditiva. Crea `ads_campaign_share`. Diario: idx 97, `when` 1799700000000.
- **Aplicación en local:** las dos se aplicaron en la base local con copia previa
  (`backups/backup_pre_ads_utiles_20261129.sql` y `backup_pre_ads_cuota_20261129.sql`). El SQL literal está en los archivos y en
  los documentos de sesión de 5B y 5A.

## Decisiones técnicas tomadas en auto mode
- **G7 en modo simulado:** solo se enseña, no se aprueba. Para probar la aprobación, la prueba pasa a modo real con cuentas
  reales y vuelve después a simulado.
- **«Visto» en un aviso «Para que lo sepas»:** cuenta como criterio (neutral), no como ruido.
- **La cota del presupuesto:** se mantiene la del desarrollador (perdido ÷ cuota) hasta la tanda 6.0. Fable la da por
  optimista y propone X ÷ (1 − X), que es su R1.

## Qué verificar manualmente
- **Google Ads → Aprendizaje → «Avisos útiles»:** en simulado debe salir la tasa y no el botón «Cambiar a X».
- **La ficha de una cuenta simulada:** secciones «Campañas» y «Visibilidad», con la frase de cada 100 búsquedas, la tendencia y
  el diagnóstico.
- **Cartera:** ayer y tendencia; filtrar, recargar y comprobar que se mantiene el filtro.
- **Una tarjeta «Para que lo sepas»:** solo debe tener «Visto».

## Pendientes detectados
- **Tanda 6.0 (R1-R5 de Fable) antes de la cuenta real.** La propuesta de la tanda 6 está en §16 de `docs/ESTADO.md`.
- **Menores del revisor:** `history.replaceState` de Cartera descarta otros parámetros, y comentarios con nombres antiguos.
- **Datos viejos de la calibración:** borrar `calibration` y `calibrationMarks` de `ads_settings.state` necesita el OK de Enric.
- **Lo que solo confirma Google:** que «< 10 %» llega como 0,0999 y que existen los campos de `campaign_share_extra`. Se
  comprueba con la sonda el día 0.
