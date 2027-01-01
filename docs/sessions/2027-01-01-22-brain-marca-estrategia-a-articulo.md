# Brain lleva una marca: de la estrategia al artículo
**Fecha:** 2027-01-01  
**Rama:** feature/marca-f-ver-cambio  
**Commit:** 31009c19220a63d3ac801c9329839be21565a15f

## Qué se construyó
Encargo BRAIN-MARCA, base `2501c514`. Construye Opus 5.6.

- `lib/seo/articulos/articulos.ts`: `esParaArticulo` y `adoptBrief`. El guion de un artículo nuevo de la estrategia pasa a la máquina de artículos y Brain lo escribe. `withdrawArticle` salta también su trabajo en la estrategia.
- `lib/seo/estrategia/ciclos.ts`: marca los guiones que son para artículo y los encarga por esa vía. Adopta el trabajo de base que dejó abierto una estrategia anterior y aprovecha los guiones de una cancelada.
- `lib/seo/estrategia/cambio.ts`: retirar una apuesta descarta sus artículos sin empezar, y el mapa puede volver a proponerlos.
- `lib/seo/estrategia/adelantar.ts`: `briefReady`, para encargar en cuanto el guion está listo.
- `lib/seo/tareas/tareas.ts`: la tarea de un artículo que se dejó para terminar no se cierra ni se reabre en cada pasada.
- `lib/seo/contenido/briefs.ts` y `article-rules.ts`: reintento si Google tarda; redactor con Opus 5.6 y ajustes por web.
- `lib/seo/demanda/agrupar-rules.ts`: se apartan los temas médicos, legales o financieros en webs que no son de esos profesionales.
- `lib/web/runs/ver-rules.ts` y `trabajos/[id]/trabajo.tsx`: las capturas se abren donde empieza el cambio.
- `lib/seo/competencia/competencia.ts` y `palabras-panel.tsx`: más margen de tiempo y aviso de lo que tarda.
- Mapa Visual, ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
### Quién escribe los artículos de la estrategia (protocolo de decisión)
Problema: al aprobar una estrategia salía un encargo de ClickUp «Redactar la página». El artículo que Brain ya sabía escribir no aparecía en «Artículos» ni generaba tarea.

Tres puntos de vista:
- **Responsable de SEO:** quiere una sola tarea, «Revisa el artículo», con el texto hecho.
- **Arquitectura:** una sola fuente por contenido. Dos caminos a la vez acaban en dos tareas y dos mediciones.
- **Costes y operaciones:** al desplegar no puede escribirse de golpe todo lo aprobado en clientes reales.

Alternativas:
- **A, no hacer nada.** Descartada: una persona redacta a mano lo que Brain ya sabe hacer.
- **B, artículo y encargo de ClickUp a la vez.** Descartada: dos trabajos para lo mismo, y cerrar el encargo antes de publicar fecha mal la medición.
- **C, artículo en lugar del encargo.** Elegida, pero acotada.

Auditoría independiente (Fable 5.2, solo lectura de código): recomendó C acotada a artículos nuevos y a guiones pedidos tras el despliegue. Encontró además que la tarea del artículo se cerraría y reabriría en cada pasada al retirar su apuesta; está corregido y probado.

Sin verificar: cuántos trabajos aprobados con guion hay hoy en producción. No les afecta, porque solo cuentan los guiones marcados.

### Otras
- **Redactor con Opus 5.6**, por la decisión de Enric del 31 dic. Coste estimado por artículo: 0,10-0,16 $, el doble que antes. Falta medirlo.
- **Lo que una persona descartó en el mapa no vuelve** por la estrategia: se salta y se dice el motivo.
- **Cada web por temas vuelve a ordenar sus búsquedas una vez**, al subir la versión de las reglas.

## Pruebas en real (MuyNoni y DecoranWo, haciendo de Jesús)
- Estrategia de DecoranWo aprobada: 4 trabajos de base y 16 artículos.
- Artículo «Cocina moderna en blanco» escrito en unos 2 minutos, con la versión anterior del redactor. Buen texto, sin datos inventados y con dos avisos «[verificar: …]» evitables.
- Estrategia de MuyNoni propuesta y sin aprobar: traía nutrición parenteral y enteral, impropias de una revista de belleza.

## Qué verificar manualmente
- SEO → proyecto → Estrategia → «Hacer ahora» en un artículo nuevo: en unos minutos sale «Revisa el artículo» en Tareas, sin encargo en ClickUp.

## Pendientes detectados
- Repetir en real con esta versión: un artículo entero hasta publicarlo, y los temas de MuyNoni.
- Actualizar una página existente desde la estrategia sigue como encargo de ClickUp.
- El artículo «Cocina moderna en blanco» se encargó antes de este cambio y no aparece en «Artículos».
- Si un guion que ya se estaba preparando se aprovecha para la estrategia, puede perder la marca y salir como encargo.
- Revisión: `auditor-ux` (Fable 5.2, aprobar con cambios, aplicados) y `revisor-codigo` (Sonnet 5.6, aprueba) sobre `21be9113`. Las correcciones se revisan aparte.
- Apuntado: un artículo aprobado en el mapa ya no se descarta al retirar una apuesta que lo aprovechaba.
