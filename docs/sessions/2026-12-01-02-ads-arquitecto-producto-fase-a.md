# Product Architect · fase A: skill, agentes, regla, documentos y pruebas
**Fecha:** 2026-12-01  
**Rama:** feature/ads-arquitecto-producto (worktree `.claude/worktrees/ads-arquitecto`)  
**Commit:** b543e4f7

Ejecutor: **Claude Opus 5.5** (sesión de ejecución de la fase A). Diseño de origen: informe de la fase 1 de **Claude Fable 5.2**
(`docs/ads/INFORME-FASE1-PRODUCT-ARCHITECT.md`), con las 10 decisiones de Enric del 1 dic 2026 (todas aprobadas; la 7
ampliada a la estructura de la información de Hoy y de la ficha de cuenta). **Sin fusionar, sin subir y sin desplegar**
(decisión 10). En esta sesión no se ha invocado a Fable ni al auditor: la fase A construye la infraestructura; su uso real
empieza en la fase B.

## Qué se construyó
- `.claude/agents/arquitecto-producto.md`: agente de diseño, `model: fable`, `effort: high`, solo `Read, Grep, Glob`,
  precarga la skill; inventario obligatorio, jerarquía de instrucciones, límite de dos vueltas.
- `.claude/agents/auditor-ux.md`: agente de auditoría, `model: opus`, `effort: high`, solo `Read, Grep, Glob`; contexto
  limpio (no usa el razonamiento del diseño), clase D/H/E/O/L, gravedad, filtro de confianza y formato de `revisor-codigo`;
  lo estético nunca bloquea.
- `.claude/skills/arquitecto-producto/SKILL.md` (175 líneas): modos `auditar`, `planificar`, `diseñar`, `revisar`, `validar`;
  paso 0 de inventario; profundidad por tamaño (menor, medio, mayor); dónde queda constancia; honestidad de modelos.
- `.claude/skills/arquitecto-producto/referencia/`: `principios.md` (personas, decisión → evidencia → cifra, modo «operar»,
  jerarquía, densidad, usar lo que existe, **presupuesto de pantalla con el marcador «PENDIENTE DE LA REGLA DEL PILOTO»**),
  `tablas-y-datos.md`, `formularios-navegacion.md`, `redaccion.md`, `graficas.md` y `fuentes.md` (repo, SHA, licencia y
  dónde se usa cada idea; nada copiado).
- `.claude/rules/ads-ui.md`: regla por ruta (`paths` a las pantallas de Ads) que orienta al tocarlas.
- `docs/ads/PRODUCTO-ADS.md`, `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`, `docs/ads/PATRONES-UI-ADS.md`: los tres documentos
  de conocimiento, cada uno con su gobierno (fuente de verdad de qué, quién y cuándo lo actualiza, cómo se registra y se
  retira una decisión). El de arquitectura lleva la tabla de rutas que lee la prueba.
- `docs/ads/AUDITORIA-UX-2026-12-01.md`: copia fechada del informe R4 de Fable, con una nota de cabecera.
- `tests/ads-ux-navegacion.test.ts`: mapa de rutas del documento = páginas reales; pestañas que apuntan a rutas existentes;
  pestaña marcada declarada = la que ilumina `ads-tabs.tsx` (lee sus reglas `active`); tipo de cada ruta; migas con nombre
  salvo los siete tramos pendientes. 7 pruebas y 6 `it.todo` del piloto.
- `tests/ads-ux-patrones.test.ts`: cero colores fijos; trinquetes (no crecen) de `function Flash` (15), formateadores
  locales (25), `confirm()` (33) y `title` en elementos HTML (7); definición de agentes, skill y regla. 9 pruebas y 3
  `it.todo`.
- `CLAUDE.md`: línea del auditor de UX en «Controles que sustituyen la revisión manual» y párrafo «Arquitecto de producto y
  auditor de UX» bajo la Regla de UX mínima (decisión 3: Enric ve el texto antes de fusionar).
- `docs/ESTADO.md`: cabecera, §6.91 nueva, cronología (§18) y fila en §22.

Mapa Visual: **sin cambios**. La fase A no añade procesos, tablas, prompts, automatizaciones ni tareas del planificador; los
agentes y skills de Claude Code no son piezas del sistema que modela el mapa. `node scripts/check-architecture-map.js`:
pasa (22 automatizaciones, 20 tareas, 7 prompts, 43 tablas, 116 pasos en 16 mapas).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
1. **`auditor-ux` sin `Bash`.** El informe pide «solo leer y buscar» (§16) y el criterio 24.2 «sin herramientas de
   escritura»; `Bash` puede escribir. A diferencia de `revisor-codigo`, el auditor no ejecuta `git diff`: la sesión principal
   le pasa la lista de archivos (`/arquitecto-producto revisar` lo indica). *A reevaluar por Fable* si prefiere darle `Bash`
   con instrucción de solo lectura, como el revisor.
2. **La skill se deja invocable por el modelo** (sin `disable-model-invocation`) con una descripción estrecha a pantallas de
   Ads: según R5, una skill con esa marca no se puede precargar en un agente, y el agente `arquitecto-producto` la precarga.
3. **Regla por ruta con dos patrones**: el literal `app/(dashboard)/dashboard/ads/**` y `app/*/dashboard/ads/**`, porque R5
   dejó sin verificar si los paréntesis se toman como literales o como grupo. El segundo solo casa con esa carpeta.
4. **Trinquetes con el recuento de hoy, no con el de la auditoría.** R4 contó 14 `Flash`; hoy hay 15 (`leads-ui.tsx` tiene
   dos). Los formateadores se cuentan por apariciones (25), no por líneas.
5. **Registro de decisiones AI-01 a AI-05 reconstruido** desde el código y `ESTADO.md`, con la fecha y quién aprobó marcados
   como aproximados en el propio documento.
6. **Pruebas sin base de datos**: leen el código y afirman (estilo `tests/ads-ficha.test.ts`). La prueba de navegación lee
   las reglas `active` de `ads-tabs.tsx` con una expresión regular sobre su texto; si alguien reescribe ese archivo con otra
   forma, la primera prueba (lista de etiquetas) falla y avisa.
7. **El tipo «redirección»** se deduce de que la página llame a `redirect(` y no pinte `PageHeader`.

### A reevaluar por Fable (problemas encontrados, sin cambiar la arquitectura del informe)
- **Criterio 24.4 del informe** («`git diff --stat main` sin nada fuera de `.claude/…`, `docs/ads`, `tests/ads-ux-*` y
  `CLAUDE.md`»): las reglas permanentes obligan además a tocar `docs/ESTADO.md` y a crear el documento de sesión. Hay que
  añadir esas dos rutas al criterio.
- **Criterio 24.3 (la regla se carga al abrir una pantalla de Ads y no en `lib/ads`) no se ha podido verificar** en esta
  sesión: tras crear la regla, leí `app/(dashboard)/dashboard/ads/cuentas/page.tsx` y no apareció su contenido. Lo más
  probable es que las reglas se descubran al empezar la sesión (y esta empezó antes de crearla), así que no es concluyente.
  Hay que probarlo en una sesión nueva abierta en el worktree; si no se carga, plan B del informe (`CLAUDE.md` en la
  carpeta de Ads).
- **Criterio 24.1 (los cinco modos responden sin editar)** no se ha ejercitado: invocar `/arquitecto-producto` es parte de la
  fase B.
- **`revisar` desde el agente**: si el agente `arquitecto-producto` (sin herramienta Agent ni Bash) recibe el modo
  `revisar`, no puede lanzar al auditor ni sacar el diff. La skill lo deja en la sesión principal; conviene confirmarlo.
- **«Presupuesto de pantalla»**: la regla queda como marcador en `principios.md` y `PATRONES-UI-ADS.md` §5, y como `it.todo`.
  Falta el número, qué cuenta como bloque y qué se hace con lo que sobra (diseño del piloto).
- **Los trinquetes pueden frenar otras ramas de Ads** que añadan un `Flash` o un `confirm()` nuevo. Es lo que se busca
  (§15, punto 8), pero conviene que Enric lo sepa antes de fusionar.

## Qué verificar manualmente
- Leer el texto añadido a `CLAUDE.md` (decisión 3) antes de fusionar.
- En una sesión nueva de Claude Code abierta en el worktree: abrir un archivo de `app/(dashboard)/dashboard/ads/` y
  comprobar que aparece la regla `ads-ui.md`; abrir uno de `lib/ads/` y comprobar que no.
- `/agents` en esa sesión: que salen `arquitecto-producto` (Fable) y `auditor-ux` (Opus) y que no tienen herramientas de
  escritura. `/arquitecto-producto planificar …` responde sin editar.
- Que el modelo `fable` resuelve en la build instalada (R5: el alias está documentado; el identificador completo, no).

## Pendientes detectados
- `docs/ESTADO.md:27` sigue diciendo que `main` está en el despliegue del 23 nov (contradicción C1 de la auditoría). No se
  ha tocado: no es de esta fase.
- La cabecera de `ESTADO.md` describía como último cambio `feature/ads-oauth` aunque `main` ya tenía commits posteriores
  (`b941ffc2`, `2c3d0aca`): se antepone la fase A sin reescribir el resto.
- Fase B (12 peticiones con y sin el sistema), fase C (línea base del piloto) y fase D (piloto) pendientes; P12 y P13
  (decisión 9) van en su propia rama, fuera de esta.
- El cambio sin confirmar de `.claude/settings.json` en la copia principal (asunto A del informe) sigue siendo de Enric; esta
  rama no lo toca.

Pruebas (copia propia en el contenedor, en serie): `vitest run --no-file-parallelism tests/ads*.test.ts tests/arquitectura-guardrails.test.ts tests/seguridad.test.ts tests/auditoria.test.ts` → 40 archivos, 866 pruebas en verde y 20 `it.todo`; `tsc --noEmit` sin errores; Mapa Visual OK. La carpeta temporal se borró.
