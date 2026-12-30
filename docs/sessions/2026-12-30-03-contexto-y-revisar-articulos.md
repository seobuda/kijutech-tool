# SEO: contexto del proyecto, revisar artículos y enlaces con criterio
**Fecha:** 2026-12-30  
**Rama:** feature/seo-contexto-y-paginas  
**Commit:** fe4f43ab

Encargo de Enric (30 dic): saber qué artículos retirar, redirigir o reescribir sin tirar los que traen visitas; dejar de proponer
más de 80 enlaces a una página de Castelldefels; y poder contarle el proyecto a Brain antes de la estrategia. ID: `SEO-CONTEXTO-001`.
Base: `8a5ff99d`. Diseño y decisión: [CONTEXTO-Y-PAGINAS](../seo/CONTEXTO-Y-PAGINAS.md).

## Qué se construyó
- `lib/seo/paginas/` (`rules.ts`, `datos.ts`, `paginas.ts`) y `lib/seo/paginas-actions.ts`: leer el contexto, juzgar cada artículo, decidir qué hacer con él y encargarlo.
- `estrategia/contexto-form.tsx`: caja opcional «Cuéntale el proyecto a Brain» y lo que ha entendido.
- `contenidos/revisar-vista.tsx`: vista «Revisar artículos» (`?vista=revisar`).
- `lib/seo/expediente/servicios-rules.ts`: los servicios ya no se cortan por las comas de un paréntesis.
- `lib/seo/inventario/`: series por población, portada, tope de 15 enlaces por página de servicio y páginas que sobran fuera.
- `lib/seo/estrategia/`, `lib/seo/plan/`, `lib/seo/mapa/`: la propuesta tiene en cuenta el contexto y no trabaja sobre lo que sobra.
- `lib/seo/tareas/`: guía de las dos tareas nuevas y comprobación al marcarlas hechas.
- `tests/seo-paginas.test.ts`, `tests/seo-paginas-db.test.ts`, `tests/seguridad.test.ts`.
- Mapa Visual y `docs/ESTADO.md` §6.137.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Reglas para todo lo calculable e IA pequeña (Haiku) solo para juzgar si un artículo trata de lo que se vende. El texto del proyecto lo lee Sonnet.
- Cada dato del contexto lleva una cita del texto; si la cita no está, se descarta.
- Sin migración: contexto y juicios se guardan en `seo_dossier_facts`. Es provisional para los juicios.
- Encargar una retirada o redirección lo hace solo dirección. Brain no toca la web del cliente.
- La vista se llama «Revisar artículos» porque «Qué hacer» ya es una pestaña del proyecto.
- Auditoría de la decisión con Fable: «construir con cambios», 12 hallazgos recogidos.

## Revisión
Construyó Opus 5.6. Revisaron `revisor-codigo` (Sonnet, dos agentes, media rama cada uno) y `auditor-ux` (Fable).

- **Primera vuelta** (`ba13e48a`): código no apto por dos fallos graves; diseño apto con cambios (15 hallazgos).
  - Cerrar en ClickUp un encargo de retirar o redirigir no llegaba a Brain. Ahora se registra como los demás y no se mide en clics.
  - «/proyectos-de-actividad» se tomaba por una ficha de obra y el servicio se quedaba sin página.
  - También: contexto cambiado y sin leer, materiales tomados por poblaciones, sugerencias descartadas que ocupaban sitio, y «Deshacer» lejos de la fila.
- **Segunda vuelta** (`108dbb60`): los tres, apto. Después se cerraron los restos menores; el dictamen sobre la versión final está en el registro de Brain.
- **Sin cerrar, de gravedad baja:** el foco al pulsar «Ver N más», y poblaciones como «La Línea» no se reconocen.

Los dos prompts se probaron con los modelos reales y textos inventados: apartó «Puertas pivotantes», conservó «Vaticano» y entendió que no se quieren más páginas por población. En navegador se vieron las pantallas en claro, oscuro, 1024 y 390.

## Qué verificar manualmente
1. RFserveis y CM Ibérica → Estrategia: contar el proyecto y leer lo que ha entendido Brain.
2. Contenidos → Revisar artículos: si «Puertas Pivotantes» sale en Retirar y «Vaticano» entre las que traen visitas.
3. CM Ibérica → Contenidos → Enlaces: que Castelldefels ya no reciba las propuestas de toda la web.

## Pendientes detectados
- Las tareas de enlaces ya encargadas con el mapa anterior no cambian solas.
- Los dos prompts nuevos viven en el código: ni se editan ni se examinan desde el panel hasta que haya una migración.
- El texto de contexto de cada cliente lo tiene que escribir el equipo.

## Segunda entrega: lo que enseñaron los datos reales

La primera (`14d0ad2e`) se desplegó el 30 dic a las 08:05 UTC, con 5.697 pruebas bien. Al rehacer el mapa de RFserveis y CM Ibérica salieron tres fallos del motor. Detalle y corrección en `docs/seo/CONTEXTO-Y-PAGINAS.md` §7. Archivos: `lib/seo/inventario/rules.ts`, `lib/seo/inventario/inventario.ts`, `lib/seo/paginas/rules.ts`, `lib/seo/paginas/paginas.ts` y `tests/seo-paginas.test.ts`. Sin migración.

**Revisión de la segunda entrega.** Primera vuelta sobre `9e0f10e8`: `revisor-codigo` (Sonnet) no apto, porque lo que espera a una persona no tenía botón para decidirlo; `auditor-ux` (Fable) apto con mejoras de texto. Se corrigió todo: botón «No interesa» en «Aún no se puede saber», palabras genéricas o de población que no bastan para colgar de otra página, huecos de la estrategia que solo son de enlaces, aviso de cerrar antes la tarea de enlaces y textos. El dictamen final está en el registro de Brain.

## Tercera entrega: enlaces hacia obras

La segunda (`9318e35c`) se desplegó el 30 dic con 5.702 pruebas bien y los dos dictámenes aptos. En producción, RFserveis propone retirar 6 y CM Ibérica 2; locales comerciales ya no sale en Retirar ni en Redirigir. Quedaba un fallo: artículos de naves y de locales colgaban de fichas de obra. Corrección en `lib/seo/inventario/rules.ts` y su prueba; detalle en `docs/seo/CONTEXTO-Y-PAGINAS.md`. Construye Opus 5.6; el dictamen de `revisor-codigo` (Sonnet) está en el registro de Brain. Sin migración ni cambios de pantalla.

**Desplegada** el 30 dic (`dbe42fba`): 5.704 pruebas bien, 16 de 16 simuladas, 0 errores. `revisor-codigo` no apto sobre `65ddafb7` (la página buena se cambiaba por otra con más clics) y apto sobre `dbe42fba`; `auditor-ux` apto en ambos.

**Comprobado en producción:**
- CM Ibérica: 10 artículos cuelgan de «Reformas de locales comerciales en Barcelona» y 19 de «Reforma y mantenimiento de naves en Barcelona». 74 enlaces por poner. 2 artículos por retirar.
- RFserveis: 6 por retirar. «Puertas Pivotantes» sale en «Aún no se puede saber» porque tiene trabajo en marcha.

**Queda:** en RFserveis, la página de servicio de escaleras elegida es «Instalación de escaleras a medida por zonas»; si no es la buena, se cambia con «Corregir» en Contenidos → Páginas.
