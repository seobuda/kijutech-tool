# Mirar la causa y no el síntoma
**Fecha:** 2027-01-02  
**Rama:** feature/marca-n-coletilla  
**Commit:** d29a6d8c  

Encargo BRAIN-MARCA. Base en producción: 75fb1adc. Construye Opus 5.6. Sale de usar Brain en muynoni.com y decoranwo.com tras publicar la tanda M.

## Qué se construyó
- `lib/seo/plan/rules.ts`, `plan.ts`: los títulos largos por la misma coletilla del plugin de SEO son una sola tarea, «Acortar la coletilla de los títulos» (`coletilla_titulos`). Los que ni así caben siguen en «Reescribir el título». Si alguien la descarta, todos vuelven a pedirse uno a uno.
- `lib/core/techniques.ts`, `lib/seo/tareas/{ejecutor,guia-fichas}.ts`: la técnica nueva y su guía. De momento la hace una persona.
- `lib/agentes/integrations.ts`, `lib/core/capabilities.ts`: pedir a DataForSEO desde qué páginas de una web se enlaza a otra.
- `lib/seo/enlaces/`: antes de juzgar una web que enlaza a la competencia, Brain busca la página que lo hace y juzga esa. La consulta va dentro del tope de Autoridad y no se repite.
- Textos de SEO: «1 propuesta» y «4 propuestas» en vez de «propuesta(s)».

## Probado
- En producción, con la tanda M: DecoranWo pasa de 0 a 50 huecos de enlaces. Las cinco webs elegidas se descartaron, tres de ellas por ser «la portada comercial» de una empresa: de ahí el cambio.
- Examen con la IA real del mensaje de enlaces: 7 de 7, con un caso nuevo de una tienda cuyo artículo ya enlaza a otra guía.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Coletilla de los títulos, con auditoría de Fable 5.2: «construir con cambios». Está en [el plan](../web/habilidades/PLAN-COLETILLA-TITULOS.md). Se agrupa en el plan de arreglos y no se esconden avisos en la auditoría. La operación del plugin queda para su próxima versión.

- Descartar la coletilla por «No es prioritario» o «Ya está hecho» no la convierte en muchas tareas. Con los otros motivos, los títulos vuelven uno a uno.
- Revisión: Sonnet 5.6 y Fable 5.2, sobre 78db78ff. Sin hallazgos graves; se arreglaron los medios y bajos antes de publicar.

## Qué verificar manualmente
- Qué hacer → Arreglos → «Rehacer con los hallazgos de ahora» en MuyNoni: sale una tarea para la coletilla.
- Autoridad → «Buscar webs» en DecoranWo: las webs llevan la página concreta, no la portada.

## Pendientes detectados
- Sin comprobar con una consulta real: el filtro por dominio de origen de DataForSEO y su coste. Su documentación no dice si el dominio lleva «www»; se piden los dos.
- Operación `seo.plantilla` en el conector.
