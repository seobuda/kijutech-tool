# SEO v2 · Especificación

**Estado:** en construcción en `feature/seo-v2` (26 dic 2026). Sin desplegar. Encargo de Enric del 26 dic 2026.

**Resultado:** el sistema investiga, planifica, prepara y comprueba. Jesús ejecuta, Jesús o Mayi llevan los artículos y Enric aprueba rumbos y excepciones.

Diseño visual: 34 pantallas en el lienzo privado de Enric («SEO v2 de Brain»). Manda el diseño salvo que choque con las reglas de `CLAUDE.md`.

## 1. Pantallas

Espacio **SEO** de la única columna izquierda:

| Entrada | Ruta | Permiso |
|---|---|---|
| Mi día | `/dashboard/seo` | view |
| Clientes | `/dashboard/seo/clientes` | view |
| Artículos | `/dashboard/seo/articulos` | view |
| Novedades | `/dashboard/seo/novedades` | view |
| Supervisión | `/dashboard/seo/supervision` | admin |
| Ajustes | `/dashboard/seo/ajustes` | admin |

Pestañas del cliente (`/dashboard/projects/<id>/…`). La segunda fila solo sale si el grupo tiene más de un apartado:

| Pestaña | Apartados |
|---|---|
| Resumen | `resumen`, `expediente` |
| Qué hacer | `tareas` (nuevo) |
| Plan | `rumbo` (nuevo: el plan único), `servicio`, `estrategia`, `plan` |
| Mapa de contenidos | `contenidos` (nuevo), `palabras` |
| Artículos | `articulos` (nuevo), `briefs` |
| Posiciones | `posiciones`, `vivo`, `ia` |
| Salud web | `salud` |
| Ficha local | `local` |
| Autoridad | `autoridad` |

## 2. Destino de cada función actual

Ninguna ruta desaparece: los avisos de Telegram y los correos enlazan a ellas.

| Hoy | En SEO v2 |
|---|---|
| Clientes → Proyectos SEO | SEO → Clientes. `/dashboard/projects` sigue abierta y marca esa entrada |
| Resumen, metodología y «Ahora» | Resumen. «Ahora» convive con la primera tarea |
| Expediente | Resumen → Expediente |
| Palabras y temas | Mapa de contenidos → Palabras |
| Plan de servicio, Estrategia, Plan de mejora | Plan: la vista única los une; las tres pantallas quedan como detalle |
| Briefs y artículos | Artículos. Los briefs quedan como detalle |
| Posiciones, Leads y visitas, Asistentes de IA | Posiciones |
| Salud, Local, Autoridad | Su pestaña |
| Rendimiento del Jefe SEO y Fuentes | SEO → Ajustes, con enlace a cada una |
| Configuración SEO y Fichas (`seo/admin/*`) | SEO → Ajustes. El enlace solo lo ve quien puede abrirlas (superadministrador) |
| Keyword research, Clusters, Competidores, Radiografía, Kickoff, Onboarding (`projects/<id>/seo/*`) | Resumen → Expediente → «Herramientas anteriores» |
| Editar proyecto, Archivados, «Nuevo → Proyecto SEO» | Igual que hoy |
| Estrategia y Rendimiento web (de la agencia) | Siguen en Clientes: no son solo SEO |

## 3. Decisiones

Tres puntos de vista: dirección de una agencia SEO, arquitectura del software, y seguridad y costes.

**D1 · El mapa de contenidos se guarda en tablas propias.** Alternativas: calcularlo al abrir la pantalla (lento, y no recuerda lo que corrige una persona); usar `findings` (no describe páginas sanas). Lo que corrige una persona queda bloqueado campo a campo (`locked`) y el cálculo no lo pisa.

**D2 · Las tareas se guardan en `seo_tasks`, con su explicación.** Nacen de trabajo con contenido (propuesta aprobada, solape decidido, artículo), nunca de un hueco vacío del ciclo. Alternativas: solo ClickUp (no guarda pruebas ni comprobación); derivarlas al vuelo como Ads (no permite asignar, esperar ni repartir carga). Si el trabajo ya tiene encargo en ClickUp, la tarea guarda su referencia y no crea otro.

**D3 · El artículo amplía el brief, uno a uno.** Alternativa: un circuito nuevo (duplicaría redacción, borrador y medición). `seo_articles` guarda la decisión, el responsable, los enlaces, los controles y las imágenes. **El paso no se guarda: se calcula** del brief y de esos datos, para no tener dos verdades. Hay un solo camino a WordPress y exige el control pasado. El ciclo no pide un brief de algo que ya es artículo.

**D4 · Los enlaces internos y las imágenes entran después de la limpieza del HTML.** La limpieza sigue quitando todo enlace e imagen que escriba la IA. Un paso posterior de código añade solo URL del inventario del propio cliente.

**D5 · Proveedor de imágenes intercambiable, con tope 0 $ por defecto.** Con 0 no se genera nada de pago. Las imágenes viven en Postgres (`bytea`), en tabla aparte.

**D6 · DataForSEO simulado detrás de la misma interfaz (`SerpSource`).** Un envoltorio decide en cada llamada, por cuenta. Exige las dos cosas: la cuenta con el identificador DEMO y la variable `SEO_DEMO=1`. El gasto simulado es 0 $. En producción no existe la variable. Una cuenta real nunca recibe datos simulados, y la DEMO nunca llama al servicio real.

**D7 · El plan único une vistas, no tablas.** Lee rumbo, trimestre y mes de las tablas actuales. Fusionarlas sería una migración destructiva.

**D8 · Aprobar el trimestre solo aprueba sus meses.** No encarga nada en ese momento. La pasada diaria existente crea los encargos a dos semanas vista, y entonces nace la tarea explicada. El botón avisa antes: habrá encargos en ClickUp y consultas de pago. Sustituye al lote mensual de los dos primeros ciclos, según el supuesto del plan que aprobó Enric el 26 dic; aprobar mes a mes sigue disponible.

**D9 · Canibalización sin IA de pago.** Cruza búsquedas compartidas en Search Console, parecido de títulos y encabezados, y `simhash`. Los embeddings guardados se usan si existen; no se piden nuevos sin permiso. Solo se comparan páginas con búsquedas o palabras de tema en común.

## 4. Tareas

- **Origen:** propuestas del plan, hallazgos graves, páginas que se pisan, enlaces, artículos y novedades.
- **Identidad:** `dedupe_key` por proyecto. Repetir el cálculo no duplica.
- **Estados:** `pendiente` → `esperando` → `hecha` → `verificada`; también `no_problema` y `cerrada`.
- **Vuelve sola:** si a la fecha de comprobación el origen sigue abierto, pasa a `pendiente` y suma una vuelta.
- **Vuelve a abrirse:** si algo verificado o cerrado reaparece. «No es un problema» se respeta 90 días.
- **Con encargo en ClickUp:** cuando el encargo se cierra, la tarea pasa a `hecha`.
- **Se cierra sola:** si el origen se resuelve, pasa a `cerrada`.
- **Contenido:** qué pasa, qué ganamos, pasos y cómo saber que está bien. Confianza y nivel, como en Ads.
- **Responsable:** el de la tarea; si no, el del proyecto; si no, el del servicio en la ficha del cliente; si no, «sin asignar» y sale en Supervisión.

## 5. Mapa de contenidos

- **Tipo:** `transaccional`, `articulo`, `otra`. Reglas: datos estructurados, ruta, fecha, intención de sus búsquedas y servicios confirmados.
- **Papel:** `servicio`, `pilar`, `satelite`, `suelta`. El pilar es el artículo más amplio de su tema; el satélite apunta a él con `parent_id`.
- **Se pisan:** dos URL con búsquedas compartidas y contenido parecido. Se guarda la prueba de cada señal. Decisiones: unir y redirigir, diferenciar, dejar.
- **Enlaces:** satélite → pilar, pilar → satélite y artículo → servicio que falten; páginas aisladas; el mismo texto apuntando a destinos distintos.
- **Propuestas:** nuevo, actualizar y fusionar. Antes de proponer uno nuevo se comprueba que nada publicado lo cubra.

## 6. Artículo

Ocho pasos: propuesta, brief, artículo, enlaces, imágenes, control, borrador y medición. El control bloquea el borrador si hay un enlace fuera del inventario, un parecido alto con otra página, falta texto alternativo o quedan datos sin confirmar. Publicar lo hace siempre una persona en WordPress.

## 7. Novedades y ensayos

Cada novedad dice a qué clientes afecta y por qué, con reglas. Una persona la marca como tratada, crea tareas o abre un ensayo. Un ensayo tiene hipótesis, páginas de prueba y de control, métrica, fechas y conclusión.

## 8. Lo que espera a Enric

- Rol de WordPress que suba imágenes sin publicar. Hoy se rechaza todo usuario con `upload_files`.
- Clave y tope de gasto de imágenes. Saldo de DataForSEO.
- Primer borrador real y despliegue.

## 9. Auditoría de estas decisiones

26 dic 2026, Fable 5.2, solo lectura. Cinco fallos graves, todos corregidos arriba y en la migración antes de construir: aprobar encargaba al momento (D8), tareas de huecos sin contenido (D2), propuestas duplicadas con el ciclo (D3), dos estados del artículo (D3) y simulador que pisaba la fuente real (D6).

De los medios se corrigieron además:

- Proveedor de imágenes por defecto «ninguno» y gasto en el libro común, para que borrar un artículo no libere tope.
- Validación de cada enlace al componer el HTML.
- Comprobación de cuenta y proyecto en cada identificador que llega del navegador.
- Bloqueo por campo, fecha de publicación, periodo de las cifras e índices.

Asumido: las claves entre páginas no llevan el proyecto en la base; lo comprueba el código. Las imágenes engordan las copias de la base: se guardan reducidas y el tope por imagen es de 5 MB.
