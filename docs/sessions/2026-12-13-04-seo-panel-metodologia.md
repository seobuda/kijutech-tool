# SEO: el proyecto sigue la metodología (Resumen, navegación, sin web)
**Fecha:** 2026-12-13  
**Rama:** feature/seo-panel-metodologia  
**Commit:** 8fa4340

Pedido de Enric: «al entrar a un proyecto SEO no me da un panel con lo que necesito, ya ni me acuerdo qué proceso se realiza
al crear un proyecto nuevo… el SEO tiene una metodología». Preparado con Fable 5.2 (diseño e inventario), construido con Opus.

## Qué se construyó
- `lib/seo/metodologia/rules.ts` (nuevo, puro): las 7 fases (negocio, competencia, palabras, web, datos, plan, contenido),
  sus estados, la fase actual, «Ahora» por prioridad y `buildDemoBrief` (brief de la web demo por código).
- `lib/seo/metodologia/view.ts` (nuevo, servidor): `getMethodologyView`, `getHeadlineFigures` (Search Console 28 + 28 días
  y leads) y `getDemoBrief`.
- `app/(dashboard)/dashboard/projects/[projectId]/resumen/page.tsx` (rehecho): tira de 5 cifras → «Ahora» + Metodología →
  tarjeta por fase, Seguimiento y Local.
- `…/resumen/ahora.tsx`, `…/metodologia-panel.tsx`, `…/_ui/cifras.tsx`, `…/resumen/web-demo.tsx` (nuevos).
- `…/analisis-inicial.tsx` (borrado: lo sustituye el panel de la metodología).
- `…/seo-nav.tsx`: Resumen · Análisis · Plan · Contenido · Local · Resultados; «Editar proyecto» en vez del engranaje.
- `…/palabras/page.tsx` y `palabras-panel.tsx`: la competencia en vista propia (`?vista=competencia`), visible sin Search Console.
- `lib/seo/arranque-actions.ts`: `continueWithoutWebAction` (admin).
- `lib/seo/arranque/arranque.ts` y `rules.ts`: la etapa del plan de servicio lee `seo_master_plans`.
- `lib/projects/actions.ts`: crear o editar un proyecto SEO entra en su Resumen.
- `…/expediente/puesta-en-marcha.tsx`: mensaje ajustado al panel nuevo.
- `tests/seo-metodologia.test.ts` (nuevo).
- Documentos: `docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md`, `docs/seo/ARQUITECTURA-INFORMACION-SEO.md`,
  `docs/recorrido/ANALISIS-PREVIO-2026-12-13.md` (análisis previo del módulo «Recorrido del usuario», nada construido),
  `docs/ESTADO.md` §6.123, `docs/diseno/APLICAR-AL-RESTO.md`.
- Mapa Visual: descripción del nodo «Análisis inicial» (`lib/seo/salud/process-map.ts`). `check-architecture-map.js` pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Navegación (alternativa C del diseño de Fable)**: reagrupar en 6 pestañas sin cambiar rutas. Descartadas: rehacer las
  rutas por fase (rompe enlaces desde `lib/**`, avisos y Telegram) y dejarla como estaba (no se entiende el proceso).
- **La metodología se calcula con los hechos del análisis inicial** (`gatherFacts`), sin tabla nueva: un único criterio de
  «hecho» y nada que sincronizar.
- **Web demo, paso A**: brief por código y «Seguir sin web». Encargar la demo al agente de Desarrollo web directamente
  queda fuera: el SEO no puede llamar al módulo Web (barreras), haría falta pasar por el núcleo (`agentJobCreator`) y el
  módulo Web está apagado.
- **Salen del Resumen** las tarjetas de vigilancia, páginas importantes y cambios (siguen en Salud técnica): no responden
  a «¿qué hago ahora?» y se pasaban del presupuesto de atención.
- **Tira de cifras propia del SEO** en vez de `KpiCard` (mayúsculas) o la de Ads (barreras).

## Revisión y auditoría (Fable 5.2)
- **Revisor de código**: aprobar con cambios; 0 graves. Medio arreglado: las fases ignoraban lo omitido por un administrador
  («Seguir sin web» dejaba la fase 5 en rojo para siempre). Menores arreglados: filtros por cuenta en las consultas nuevas,
  ideas de demanda descartadas fuera del brief, hecho confirmado primero, comparación de 28 días solo con historial completo,
  enlaces a Editar proyecto solo con permiso de edición, palabras «hecho» que retrocedía al terminar la descarga.
  Sin arreglar: `gatherFacts` corre dos veces por carga mientras el análisis está abierto (latencia, sin coste).
- **Auditor de UX, vuelta 1**: bloquear por dos altos, arreglados: «Ahora» daba «Nada pendiente» con fases sin resolver
  (ahora nombra la primera fase sin resolver, o «En marcha: …») y «Buscar competencia» estaba desactivado sin mapa de
  palabras (ahora busca con los servicios). Medios arreglados: espaciado entre bloques, estados «rastreando» y «rastreo
  fallido», tarjetas sin estado repetido, nombres (fase 6 «Plan de servicio», «Encargos medidos», nota de competidores),
  confirmación al volver a analizar, un solo «Empezar análisis», error técnico sin crudo. **Vuelta 2: aprobar**; sus dos medios (lo omitido en todas las etapas, competencia omitida en gris) también arreglados.

## Qué verificar manualmente
- Abrir un proyecto SEO con datos: tira de cifras con variación, «Ahora», 7 fases, tarjetas; enlaces de cada fase.
- Proyecto recién creado: al crearlo entra en su Resumen; «Empezar análisis» desde «Ahora».
- Proyecto sin web: brief de la web demo, «Copiar brief» y «Seguir sin web» (admin).
- Palabras → Competencia en un proyecto sin Search Console.
- Navegación: las 6 pestañas y «Editar proyecto»; al guardar vuelve al Resumen.

## Pendientes detectados
- Prueba intermitente `tests/ads-hoy-carga.test.ts` (falla 1 de cada 3 veces sola, comparación profunda de Hoy): arreglar en
  una rama de Ads, no en esta.
- Auditoría UX pendiente de menor gravedad: Conexiones del panel (cajas dentro de caja), «Search Console sin permiso» en
  «Ahora» lleva a Editar proyecto, cabecera larga de Palabras en la vista Competencia, enlaces en `text-primary` en vez de
  `text-brand`, formulario de «continuar sin» sin etiqueta ni Cancelar, «Cancelar» de Editar proyecto vuelve a la lista.
- Recortar los párrafos de `PageHeader description` de las sub-vistas SEO (Palabras, Salud, etc.), como en Ads.
- Paso B de la web demo: encargo al agente de Desarrollo web vía núcleo cuando el módulo Web se encienda.
- Medir con `revision-visual` en navegador (no se ha visto pintado: el entorno local con la app arrancada rompe el
  webhook de Telegram de producción).
- Módulo «Recorrido del usuario»: análisis previo hecho; esperan las preguntas a Enric.
