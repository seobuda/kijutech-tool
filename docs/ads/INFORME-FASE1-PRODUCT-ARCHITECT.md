# Informe de la fase 1 · Product Architect (piloto en Google Ads)

**Para:** Enric · **Fecha:** 1 dic 2026 · **Redacta:** Claude Fable 5.2, como arquitecto principal
**Estado:** fase 1 terminada, en solo lectura. **No se ha tocado el repositorio, ni Git, ni la configuración, ni se ha instalado nada.** Aquí me detengo (encargo §25).

**Quién ha hecho qué en esta sesión (tal cual, sin adornar):**

| Informe | Tema | Modelo |
|---|---|---|
| R1 | Interface Design y UI/UX Pro Max | Opus 5.5 |
| R2 | Impeccable, Claude Design Skills y frontend-design de Anthropic | Opus 5.5 |
| R3 | Benchmark de productos y validación en navegador | Sonnet |
| R5 | Mecanismos reales de Claude Code (documentación oficial) | agente `claude-code-guide` |
| R4 | Análisis de nuestra plataforma y auditoría del módulo Ads | **Fable 5.2** (yo) |
| Este informe | Síntesis y decisiones | **Fable 5.2** (yo) |

Los modelos de R1, R2, R3 y R5 los conozco por el orquestador; no los puedo comprobar desde aquí. De los informes ajenos he
verificado en el repositorio lo que uso sobre nuestro código (lo indico). **Lo que dicen de repositorios y webs externas no
lo he vuelto a comprobar**: va citado con su informe de origen y vale lo que valga esa lectura.

Los informes completos están en `…\scratchpad\pa\` (R1 a R5). **Leyenda:** HECHO (comprobado, con fuente) · INFERENCIA ·
RECOMENDACIÓN.

---

## 1. Resumen ejecutivo (dos minutos)

1. **El módulo de Google Ads está bien construido pantalla a pantalla.** Ya pasó seis rondas de revisión, y casi todo lo
   que se encontró está arreglado y con pruebas. No hace falta rediseñarlo.
2. **El problema que describes es real, y está localizado.** Lo que falla no es el aspecto, sino el conjunto: cada ronda
   añadió su pieza donde había hueco y nadie tenía el encargo de mirar el mapa entero. Tres ejemplos comprobados en el código:
   - Al cambiar de pestaña dentro de una cuenta se pierden el nombre, el número y el botón de abrir Google Ads.
   - Poner a punto los avisos obliga a pasar por siete sitios de tres pestañas, con dos cosas llamadas «Calibración» y dos
     llamadas «Vista previa».
   - Hay dos tablas de campañas distintas en la misma cuenta.
3. **No recomiendo instalar ninguna de las skills externas.** Las cinco se han leído archivo por archivo. Dos traen riesgos
   serios para nuestras reglas (una descarga y ejecuta un programa en tu ordenador en cada edición y tiene telemetría
   activada; la otra instala siete skills de golpe, algunas con claves y servicios de pago). Las otras son seguras pero
   empujan hacia webs «con personalidad», que es lo contrario de una herramienta de trabajo. **Su conocimiento sí vale**:
   propongo escribirlo nosotros, en español y adaptado, citando las fuentes.
4. **Lo que propongo construir es pequeño:** una skill propia (`/arquitecto-producto`), dos agentes (uno que diseña, otro
   que audita sin poder editar), tres documentos de conocimiento de Ads y un puñado de pruebas automáticas. Sin
   dependencias nuevas. El encargo sugería trece documentos y seis recursos externos; creo que eso sería más burocracia
   que calidad, y lo explico en §10 y §14.
5. **La pieza que más cambia el resultado no es de diseño.** Es un paso obligatorio antes de diseñar nada: hacer inventario
   de lo que ya existe. Tu ejemplo («detectar problemas en las landings y priorizarlos») ya está construido en buena parte
   y repartido por tres sitios. Sin ese inventario, cualquier agente te habría propuesto un módulo duplicado.
6. **Sobre «activación automática», la verdad técnica:** hoy nada puede obligar a Claude a llamar al arquitecto. Solo se
   le puede orientar. Lo único que impone de verdad son las pruebas que ya corren antes de cada despliegue, y ahí es donde
   propongo poner las comprobaciones objetivas. Un control más duro existe (un «hook»), pero cambia la configuración de
   Claude, que es decisión tuya, y no lo recomiendo para empezar.
7. **Validar en un navegador de verdad tiene tres obstáculos**, y ninguno está resuelto todavía: no tenemos Playwright
   (añadirlo es dependencia nueva y toca Docker), las pruebas actuales no abren las pantallas de una cuenta concreta, y la
   aplicación local no se puede arrancar sin más porque comparte el bot de Telegram con producción. Propongo empezar con
   el navegador Chrome que Claude ya puede manejar, sin instalar nada.
8. **Piloto propuesto:** la ficha de la cuenta, en su versión acotada («que la cuenta no se pierda al cambiar de
   pestaña»). Es donde se trabaja cada día, sus problemas están demostrados, no toca datos ni avisos y se puede medir sin
   opiniones.
9. **Dos correcciones de una línea que conviene hacer antes de conectar la primera cuenta real**, con o sin este proyecto
   (§23.4): la pantalla de inicio de Ads todavía te pide «pegar la clave de la cuenta de servicio», el método que pediste
   quitar; y tres pantallas dicen «la herramienta no cambia nada en Google Ads» cuando ya existe «Aplicar en Google Ads».
10. **Necesito diez decisiones tuyas.** Están al final (§28), numeradas, cada una con mi recomendación y lo que pasa si
    dices que no.

---

## 2. Diagnóstico de la arquitectura actual

Detalle y evidencias en R4 §1, §2 y §5. Lo esencial:

**Plataforma (HECHO).** Next.js 16.4.5, React 19.3.1, Tailwind 4.1.7, `radix-ui`, Vitest 5.1.0 (`package.json:33-49`). Todo
corre en Docker; la imagen es `node:24-alpine` (`Dockerfile.dev:1`). No hay librería de gráficas ni de pruebas de navegador.

**Sistema de diseño (HECHO).** Existe y se respeta: colores como variables en `app/globals.css:14-112`, expuestas a Tailwind
(`:114-171`); piezas comunes en `components/ui/page.tsx` (cabecera, sección, insignia, cifra, estado vacío), usadas por 164
archivos. En el módulo Ads no hay un solo color fijo.

**Lo que falta son piezas, no criterio (HECHO, R4 §2.3 y §2.5).** `components/ui/` no tiene tabla, pestañas, desplegable,
plegado ni confirmación. Ads los resolvió en local, cada lote a su manera: 26 tablas a mano con dos estilos de cabecera, 14
copias de un mismo componente de mensaje, 33 confirmaciones con la ventana del navegador, 40 desplegables con las clases
copiadas. Y no usa lo que sí existe en común (`.data-table`, `dialog`, `KpiCard`, `SeverityBadge`: cero usos).

**Infraestructura de agentes y reglas (HECHO).**

| Pieza | Qué cubre | Hueco |
|---|---|---|
| `CLAUDE.md` · Regla de UX mínima | Crear, editar, borrar, vacío, volver, guardar | No dice dónde va una función ni cómo encaja con lo existente |
| `CLAUDE.md` · Protocolo de decisión | Tres puntos de vista, alternativas, auditoría de Opus | Genérico: no obliga a inventariar pantallas antes de decidir |
| `.claude/agents/revisor-codigo.md` | Fallos, seguridad, arquitectura, migraciones. Solo lectura, `model: sonnet` | **Excluye el estilo a propósito** («No informes de gustos de estilo»). La UX no la revisa nadie por diseño |
| Mapa Visual (`lib/ads/process-map.ts`, 70 nodos) | Procesos, tablas, prompts | **No es un mapa de navegación** |
| `docs/ESTADO.md` | Estado vivo, cronológico | No hay una vista «así es hoy la navegación de Ads» |
| `lib/ads/glossary.ts` y `format.ts` + pruebas | Vocabulario y formato vigilados | Solo lo centralizado; los textos sueltos se escapan |
| Pruebas `pantallas-*` del despliegue | Cada pantalla fija responde, con tres roles | Saltan las rutas con parámetro (`pantallas-rules.ts:18`): **no abren ninguna cuenta ni ningún hallazgo** |
| `.claude/settings.json` | Solo permisos (preguntar y prohibir) | **No hay hooks, ni skills, ni reglas por ruta, ni comandos** |
| Revisiones de Fable (`docs/ads/REVISION-FABLE-*.md`) | Formato probado de auditoría: identificador, línea, cambio exacto, prueba | Hecho a mano, después, y pantalla a pantalla |

**INFERENCIA.** La causa raíz del problema que describes en el encargo §1 son dos huecos de proceso: (a) nadie mira el
conjunto antes de construir, y (b) nadie revisa la experiencia después. No es falta de conocimiento estético.

---

## 3. Diagnóstico UX de Google Ads

**Límite:** auditoría hecha desde el código, sin navegador. Lo que depende de ver la pantalla va como hipótesis (R4 §7).

**Mapa (HECHO, R4 §1.2).** Una entrada en el menú (Clientes → Google Ads), cinco pestañas de módulo (Hoy, Cartera, Leads,
Aprendizaje, Ajustes) y seis sub-pestañas por cuenta (Resumen, Datos, Términos, Planificación, Mes e informe, Acuerdo). 62
archivos de pantalla. En la pestaña Datos se apilan cinco capas de navegación.

**Modelo (HECHO, R4 §1.4).** Todo cuelga de la cuenta. Campaña, landing, anuncio y palabra clave **no tienen pantalla
propia**: aparecen como secciones o como hallazgos. Es coherente con no replicar Google Ads, pero la próxima función sobre
landings no tiene hoy un sitio donde colgar.

**Lo que funciona y hay que conservar (HECHO, R4 §3.0).**
- Hoy como bandeja por urgencia con tope (5 decisiones y 3 «para que lo sepas»).
- «No comprobado» nunca cuenta como «bien»; «en riesgo» y no «perdido».
- De cuándo son los datos, visible en Hoy, Cartera y ficha.
- Deshacer y reabrir con rastro.
- Filtros y periodo en la dirección de la página: se pueden compartir y sobreviven a «atrás».
- El diagnóstico separa lo que cree, lo que descartó y lo que no pudo mirar.
- Vocabulario único con prueba que lo vigila.

**Juicio por capacidad operativa (R4 §3.4).**

| Capacidad | Juicio |
|---|---|
| Detectar rápido | Buena |
| Priorizar | Buena dentro de Hoy; floja entre cuentas (no filtra por cuenta, cliente ni tipo) |
| Identificar causas | Buena para la caída de leads; básica en los otros 14 tipos |
| Actuar | Buena; sin acciones en bloque |
| Comprobar resultados | Existe, repartida en tres sitios |
| Impacto económico | Parcial: no todas las reglas calculan el dinero en riesgo |
| Muchas cuentas | Buena |
| Ahorro de trabajo | Buena en diseño, **sin medir**: aún no hay ninguna cuenta real conectada |

---

## 4. Problemas encontrados y evidencias

Tabla resumida. La ficha completa de cada uno (impacto, causa probable, solución) está en R4 §3. Clase: **D** demostrado ·
**H** hipótesis · **O** oportunidad · **L** limitación técnica.

| # | Problema | Evidencia principal | Gravedad | Clase |
|---|---|---|---|---|
| P1 | La cuenta no tiene cabecera persistente | `ADS/cuentas/[accountId]/layout.tsx:5-17`; `page.tsx:132-192` | Alta | D |
| P2 | Migas rotas («Cuentas › Detalle › datos») | `components/app-shell/nav.ts:379`; `app-shell.tsx:340-341` | Media | D + L (toca un compartido) |
| P3 | Los avisos se ajustan en siete sitios de tres pestañas | `alertas-view.tsx:111`, `:168`; `avisos-tareas-view.tsx:327`; `previa/page.tsx:21`; `calibracion-view.tsx:64`; `aprendizaje/page.tsx:58`; `hallazgos/page.tsx:55-80` | Alta para el dueño | D |
| P4 | `/ads/hallazgos` no es la lista de hallazgos; no hay histórico | `hallazgos/page.tsx:36`; `cuentas/[accountId]/page.tsx:237` | Media | D |
| P5 | Las subpáginas de Ajustes son botones, no navegación | `ajustes/page.tsx:42-90` | Media | D |
| P6 | Dos tablas de campañas en la misma cuenta | `cuentas/[accountId]/page.tsx:252`; `datos/page.tsx:328` | Media | D |
| P7 | Leads va por cliente y lo demás por cuenta | `cuentas/[accountId]/page.tsx:156-162` | Baja | D (hecho) / H (molestia) |
| P8 | Landings, anuncios y palabras clave sin sitio | R4 §1.4; `signals-section.tsx:75` | Media | O |
| P9 | La pantalla del hallazgo enlaza a sí misma y siempre vuelve a Hoy | `finding-card.tsx:126-128`; `hallazgos/[findingId]/page.tsx:52-56`, `:87` | Media | D |
| P10 | El hallazgo no dice con qué confianza se afirma ni de quién es | `lib/ads/views.ts:47`; sin uso en `finding-card.tsx` | Media | D |
| P11 | Tres maneras de volver, y botones que repiten las pestañas | `mes/page.tsx:27` frente a `acuerdo/page.tsx:35`, `planificacion/page.tsx:45`, `terminos/page.tsx:38`; `aprendizaje/page.tsx:37-48` | Baja | D |
| P12 | Textos de conexión anteriores a «Conectar con Google» | `ADS/page.tsx:84-85`, `:181`, `:347-348`; `cartera/page.tsx:49` | Media | D |
| P13 | «No cambia nada en Google Ads» ya no es exacto | `ADS/page.tsx:72`; `hallazgos/[findingId]/page.tsx:274`; `planificacion/page.tsx:40` frente a `terminos/apply-section.tsx:28` | Media | D |
| P14 | Flecos de vocabulario y claves en crudo en la ficha | `hallazgos/[findingId]/page.tsx:59`; `cuentas/[accountId]/page.tsx:181`, `:190`, `:387-388` | Baja | D |
| P15 | Numeración del guion a medias y en orden distinto | `cuentas/[accountId]/page.tsx:113-126`; `lib/ads/plan-labels.ts:22-23` | Baja | D |
| P16 | Lo irreversible se confirma con la ventana del navegador | 33 usos; `client-leads.tsx:264`, `:456`; `revision-ui.tsx:430` | Media | D (hecho) / H (riesgo) |
| P17 | Explicaciones solo al pasar el ratón en Datos | `datos/page.tsx:59`, `:64`, `:256`, `:260`, `:357`, `:362`, `:400` | Baja | D |
| P18 | «Esperando al cliente» admite fecha pasada | `finding-card.tsx:239` | Baja | D (no leí si el servidor la rechaza) |
| P19 | Resumen de cuenta: once secciones seguidas | `cuentas/[accountId]/page.tsx:185-402` | Media | D (recuento) / H (carga) |
| P20 | Datos: once tarjetas de cifra antes del gráfico | `datos/page.tsx:201`, `:226-230` | Media | H |
| P21 | Cartera: 13 columnas; faltan tres filtros y ordenar «Sale en» | `cartera-table.tsx:151`, `:160` | Baja | H / O |
| P22 | El esqueleto de carga es el de Hoy para todo | `ADS/loading.tsx:10-16` | Baja | D |
| P23 | Sin gráficas fuera de Datos | `datos/page.tsx:239` | Baja | O |

**Contradicciones entre documentos y código** (11, en R4 §4). Las que te afectan:

- `docs/ESTADO.md:27` dice que `main` está en el despliegue del 23 nov; está en `2c3d0aca` (1 dic). La línea 6 sí está al día.
- El veredicto de Fable da E1-E9 por abiertos y `ESTADO.md:1061-1071` por hechos. Vale ESTADO (es posterior), pero **no
  verifiqué cada punto en el código**.
- El principio «un solo lenguaje visual en toda la app» está aprobado solo en el plan del SEO (`docs/PLAN-UX-SEO.md:80`).
  Nunca se declaró común en `CLAUDE.md`, así que Ads no lo incumple: es un hueco de gobierno.

---

## 5. Análisis individual de las skills

Fuente: R1 y R2 (Opus 5.5). Cifras de GitHub a 1 dic 2026 según esos informes.

| Recurso | Versión evaluada | Qué es de verdad | Lo valioso | Lo que estorba |
|---|---|---|---|---|
| **Interface Design** `Dammyjay93/interface-design` | `2f9be32` (20 jun 2026) | Una skill de texto (unos 30 KB) y dos comandos de revisión. Un autor; más de cinco meses sin cambios; la web da error 402 | Jerarquía con cifras (peso y color antes que tamaño), densidad fijada en píxeles, «usa lo que existe», método de revisión con filtro de «gusto, no defecto» | Pide «no narrar el proceso» (choca con dejar constancia), guarda su memoria fuera de `docs/`, empuja a una «firma» estética |
| **UI/UX Pro Max** `nextlevelbuilder/ui-ux-pro-max-skill` | `8dcc92c` (30 nov 2026) | **Siete skills en un plugin**, 897 archivos, 143 scripts de Python | `quick-reference.md`: unas 140 reglas con fuente primaria (WCAG, GOV.UK, Baymard) de formularios, navegación, gráficas y accesibilidad; guía de qué gráfica usar | Su generador de «sistemas de diseño» devuelve una landing con efecto cristal para un panel de operaciones (issue #613); clasifica «agencia de marketing» como «brutalismo»; tres skills se activarían solas al leer «Google Ads» |
| **Impeccable** `pbakaus/impeccable` | `e133001` (30 nov 2026) | Un producto entero: programa en Rust, extensión, cuenta en la nube, plan de pago | **Lo mejor de todo lo visto:** modo «Operate» para herramientas, auditoría técnica en 5 dimensiones con gravedad P0-P3, crítica en dos evaluaciones aisladas | Ver §6 |
| **Claude Design Skills** `richhemsley3/claude-design-skills` | `1185d0d` (27 abr 2026) | 18 skills de texto. **3 estrellas, un único commit** | Preguntas previas de arquitectura de información, límites de navegación, patrones de gestión de datos (filtros, lote, maestro-detalle) | Restos de un sistema de diseño privado a medio renombrar, «arréglalo todo sin preguntar», WCAG 2.1 |
| **frontend-design de Anthropic** | `claude-plugins-official@0fbfda5a` | Un único SKILL.md oficial. La ruta del encargo ya no existe (borrada el 26 oct 2026) | Reglas de redacción de interfaz; ciclo plan → revisar contra el encargo → construir → criticar | Pensada para webs de marca: «toma riesgo estético» |

**¿Aporta algo diferencial la oficial de Anthropic?** (encargo §5). Según R2: procedencia y brevedad sí; auditoría,
rúbricas o algo específico de herramientas de datos, no. Es una guía para generar, no para revisar.

---

## 6. Auditoría de seguridad y licencias

Fuente: R1 §1.4-1.6 y §2.5-2.7; R2 §1.4-1.7 y §2.4-2.5. Ningún informe encontró texto del tipo «ignora tus instrucciones».

| Recurso | Licencia | Código que se ejecuta | Red y datos hacia fuera | Toca la configuración de Claude | Riesgo si se instala |
|---|---|---|---|---|---|
| Interface Design | MIT | No | No | No | **Bajo** |
| UI/UX Pro Max | MIT en la raíz; **Apache-2.0 en una subcarpeta**; un aviso no comercial citado en un issue. Ambigua | Sí: 143 `.py` y 14 `.cjs`. Uno lanza `npx shadcn … --overwrite` | Tres generadores leen `~/.claude/.env` y llaman a proveedores de imagen no evaluados; la CLI usa `GITHUB_TOKEN` si existe | El plugin no. Su plantilla `stack/` sí: aprueba todos los MCP y abre lectura de `/home` | **Medio**. Además, **malware en 9 copias (forks) del repositorio** (issue #614, 28 nov 2026); el original no está afectado |
| Impeccable | Apache-2.0 (y un archivo MPL-2.0) | Sí: **descarga un programa y lo ejecuta en el ordenador**, con verificación de huella | Telemetría **activada por defecto**; con sesión iniciada sube el nombre del repositorio y las críticas | **Sí**: escribe hooks en `settings` y los «repara» solo. Se dispara en cada edición | **Alto** para nuestras reglas |
| Claude Design Skills | MIT | No | Solo en el HTML que genera (D3 sin versión fija, fuentes de Google) | No | Bajo en seguridad, **alto en contaminación** |
| frontend-design (Anthropic) | Apache-2.0 | No | No | No | Muy bajo |

**Choques con `CLAUDE.md` (HECHO en nuestras reglas; el comportamiento externo, según R1 y R2).**
- Tres de las cinco se instalan con `npx` en el ordenador: prohibido aquí.
- Impeccable ejecuta un binario en Windows y escribe en la configuración de Claude: lo segundo es decisión solo tuya.
- UI/UX Pro Max e Impeccable crean archivos de memoria propios en la raíz, que competirían con `docs/`.

**Lo no verificado** (R1 §4, R2 §6): el código Rust y el programa de Impeccable; los 143 scripts de UI/UX Pro Max línea a
línea; ninguna skill se ha probado en ejecución.

**Licencias, conclusión (RECOMENDACIÓN).** Reescribir ideas con nuestras palabras y citar la fuente. No copiar archivos.
Las buenas prácticas no tienen dueño, y casi todas remiten a fuentes públicas (WCAG, GOV.UK, Nielsen).

---

## 7. Comparativa de capacidades

| Necesidad nuestra | Mejor fuente | Segunda | Hay que escribirlo nosotros |
|---|---|---|---|
| Dónde va una función (página, pestaña, sección, panel) | Claude Design Skills (preguntas y límites) | — | Sí: el inventario previo y las reglas de Ads |
| Evitar duplicidades | Ninguna | — | **Sí, entero.** Ninguna skill conoce nuestro producto |
| Jerarquía y densidad | Interface Design | Impeccable «Operate» | Contrastar con `globals.css` |
| Tablas densas | Nadie lo cubre bien (R1 §3) | Patrones de datos de Claude Design Skills; lote y facetas de Datadog (R3) | Sí: alineación numérica, columna fija, lote, filtros persistentes |
| Formularios, navegación, accesibilidad | UI/UX Pro Max `quick-reference.md` | WCAG directamente | Cruzar con la Regla de UX mínima |
| Gráficas | UI/UX Pro Max `charts.csv` | — | La librería es decisión aparte (no hay ninguna) |
| Redacción de interfaz | frontend-design de Anthropic | `lib/ads/glossary.ts` (ya nuestro) | En español |
| Auditar sin arreglar | Impeccable `audit` y `critique` | Interface Design `design-review` | Adaptar al formato de `revisor-codigo` |
| Memoria del diseño | Idea de Interface Design (decisión, motivo, fecha) | «Maestro + excepciones» de UI/UX Pro Max | En `docs/ads/`, no en carpetas suyas |
| Ciclo de vida de un aviso, silencios, regresión | Sentry, Datadog, Linear (R3) | — | Ya lo tenemos en buena parte (R4 §1.5) |

**Benchmark (R3, Sonnet).** Límite que el propio informe declara: se leyeron páginas públicas de documentación y de
marketing, no interfaces reales; Optmyzr, Google Ads y Figma no se pudieron observar. De sus 23 patrones, **nuestro módulo
ya tiene la mayoría** (vista de «solo lo que pide acción», posponer, deshacer, proyección de presupuesto, diagnóstico
adjunto, estado en la dirección). Los que faltan y encajan con dos personas y 25 cuentas:

| Patrón | Origen | Corresponde a |
|---|---|---|
| Acción en lote sobre hallazgos reversibles | Datadog | Hueco de R4 §3.4 |
| Atajos de teclado en la bandeja | Linear | Hueco de R4 §3.4 |
| Histórico por entidad | Sentry | P4 |
| Volver con el filtro intacto desde el detalle | Stripe | P9 |
| Agrupar avisos iguales de varias cuentas en un mensaje | Grafana | Ya existe en el diagnóstico («causa común») |

Lo que R3 desaconseja copiar, y comparto: árboles de reglas de reparto, rotación de asignación, paneles personalizables y
una nota única de 0 a 100.

---

## 8. Recursos que recomiendo integrar (como conocimiento reescrito, no instalados)

| De | Qué | Dónde iría |
|---|---|---|
| Impeccable | Reglas del modo «Operate»; auditoría en dimensiones con gravedad y línea; evaluación aislada | Agente auditor y referencia de la skill |
| Interface Design | Jerarquía y densidad con cifras; «usa lo que existe»; filtro de «gusto, no defecto» | Referencia de la skill; agente auditor |
| UI/UX Pro Max | Unas 30 reglas escogidas de formularios, navegación, gráficas y accesibilidad, citando la fuente primaria | Referencia de la skill |
| Claude Design Skills | Preguntas previas de arquitectura de información; límites de navegación; patrones de gestión de datos | Procedimiento de la skill |
| frontend-design (Anthropic) | Reglas de redacción; ciclo plan → revisar → construir → criticar | Procedimiento de la skill |
| R3 | Los cinco patrones de la tabla anterior, como candidatos a evaluar caso a caso | Documento de patrones de Ads |
| **Lo nuestro** | Formato de hallazgo de las revisiones de Fable; disciplina de `revisor-codigo`; `glossary.ts`; `PLAN-UX-SEO.md` §3 | Base de todo lo anterior |

## 9. Recursos que recomiendo descartar

| Qué | Motivo comprobable |
|---|---|
| Instalar cualquiera de los cinco | §6. Además, sus descripciones son tan amplias que se dispararían en cualquier trabajo de interfaz (R1 §2.4, R2 §2.4) |
| El generador `--design-system` de UI/UX Pro Max | Devuelve patrones de landing para un panel (issue #613, según R1) |
| Los hooks, el detector y la cuenta de Impeccable | Binario sin auditar, telemetría, escribe en la configuración |
| El «pipeline» de 9 etapas de Claude Design Skills | Autocorrige sin preguntar: contradice que el ejecutor no se apruebe a sí mismo |
| La búsqueda de «firma» o «riesgo estético» (Interface Design, Anthropic) | Encargo §16: «No impongas una estética preconcebida» |
| Playwright MCP | Redundante con el Chrome que Claude ya maneja (R3 §B.4) |
| Memoria automática de subagente (`memory:`) | Según R5, activa escritura y edición en el agente; contradice «solo lectura» y la revisión humana de la memoria |
| Agent Teams | Experimental y desactivado por defecto (R5) |

---

## 10. Arquitectura propuesta del Product Architect

**Nombre.** Propongo `arquitecto-producto`, en español como `revisor-codigo`.

**Principio.** No es un protocolo nuevo: es **el protocolo de decisión de `CLAUDE.md` especializado para todo lo que tiene
interfaz**, con un paso 0 que hoy no existe. Y un auditor que llena el hueco que `revisor-codigo` deja a propósito.

### 10.1 Piezas (cuatro, no más)

| Pieza | Qué es | Modelo | Puede editar |
|---|---|---|---|
| **Skill `arquitecto-producto`** | El procedimiento y el conocimiento. Se invoca con `/arquitecto-producto` | El de la sesión | No aplica (es texto) |
| **Agente `arquitecto-producto`** | Diseña: inventario, ubicación, flujo, boceto, criterios de aceptación. Hace también la supervisión final de cambios relevantes | `fable` | **No** (solo leer y buscar) |
| **Agente `auditor-ux`** | Revisa lo construido contra los criterios y los patrones. No recibe el razonamiento del diseño, solo el código y los criterios | `opus` | **No** |
| **Pruebas `tests/ads-ux-*.test.ts`** | Lo objetivo, convertido en comprobación | — | — |

El ejecutor es la sesión principal en Opus 5.5, como hoy. No hace falta un agente ejecutor aparte.

### 10.2 El procedimiento de la skill, con profundidad proporcional

| Tamaño del cambio | Ejemplo | Qué se hace |
|---|---|---|
| **Menor** | Un texto, un orden, una columna | Lista de salida (Regla de UX mínima y patrones). Sin agentes |
| **Medio** | Una sección nueva en una pantalla existente | Paso 0 + ubicación + criterios. Auditor al terminar |
| **Mayor** | Pantalla nueva, cambio de navegación, sistema de avisos | Todo: paso 0, tres alternativas de ubicación, flujo, boceto, criterios, revisión de Fable antes de construir, auditor y supervisión final |

Pasos del nivel mayor:

0. **Inventario** (lo nuevo y lo más importante): qué pantallas, entidades, tablas, reglas y componentes existen ya para
   esa necesidad. Sale del código, no de la memoria.
1. Necesidad real, usuario (gestora, dueño, lector) y pregunta operativa que responde.
2. Ubicación: página, pestaña, sección, panel o nada. Tres alternativas, incluida «usar lo que hay».
3. Flujo, estados, casos límite, permisos.
4. Boceto en texto y componentes existentes que se reutilizan.
5. Criterios de aceptación comprobables.
6. Constancia donde ya va: documento de sesión y el documento de arquitectura de información de Ads.

### 10.3 Jerarquía de instrucciones (encargo §12)

1. Seguridad y líneas rojas de `CLAUDE.md`.
2. Alcance: solo `app/(dashboard)/dashboard/ads/**` y `lib/ads/**`.
3. Decisiones de producto registradas en `docs/ads/`.
4. Sistema de diseño existente (`globals.css`, `components/ui`).
5. Conocimiento general de la skill.

Lo externo solo entra reescrito y en el nivel 5. Nunca manda sobre lo anterior.

### 10.4 Carga selectiva

Según R5, de una skill solo se carga siempre su descripción; el cuerpo, al invocarla; los anexos, si el cuerpo los cita.
El cuerpo será corto y los anexos (tablas, formularios y navegación, redacción, gráficas, fuentes y licencias) se abrirán
solo cuando el caso los pida.

### 10.5 Dónde me aparto del encargo, y por qué

| El encargo sugiere | Propongo | Motivo |
|---|---|---|
| Seis recursos coordinados, cada uno con su papel (§12) | Una skill y dos agentes propios | §6 y §9. Cinco juegos de reglas estéticas distintas se contradicen entre sí (R2 §4) |
| 13 documentos transversales y 5 de Ads (§15) | 3 documentos de Ads, y lo transversal dentro de la skill | Un documento a mano se queda viejo en una ronda: ya pasa con `ESTADO.md:27`. Ver §14 |
| Fable con el máximo razonamiento siempre que esté disponible (§3) | Fable para diseñar y para la supervisión final de cambios mayores | El propio encargo pide no gastar el modelo caro en lo que no lo necesita |
| Activación automática obligatoria (§13) | Orientación, más pruebas que sí imponen | §11. No puedo prometer lo que el mecanismo no da |
| Playwright (§5, §18) | Chrome que Claude ya maneja; Playwright más adelante si compensa | §25 y decisión 6 |

---

## 11. Estrategia de activación automática

**La distinción que pide el encargo §13, sin maquillar (fuente: R5; lo marcado «sin verificar» lo es en el propio R5).**

| Mecanismo | Qué hace | Impone u orienta | Propuesta |
|---|---|---|---|
| Descripción del agente («úsalo cuando…») | Claude decide llamarlo | **Orienta** | Sí |
| Regla por ruta `.claude/rules/*.md` con `paths` | Se carga cuando Claude lee o edita un archivo que coincide | **Orienta** | Sí, con `paths` a las pantallas de Ads. **Sin verificar** que el patrón admita los paréntesis de `(dashboard)`: se prueba en la fase A |
| `CLAUDE.md` dentro de la carpeta de Ads | Se carga al abrir archivos de esa carpeta | **Orienta** | Plan B si lo anterior falla |
| Una línea en «Controles antes de fusionar» de `CLAUDE.md` | Añade el auditor a la lista que ya se sigue | **Orienta** (con la fuerza de `CLAUDE.md`) | Sí, con tu visto bueno al texto |
| **Pruebas en `pnpm test`** | `deploy.sh` no despliega si fallan | **Impone** | **Sí: es el control real** |
| Hook `Stop` o `PreToolUse` | Puede bloquear | **Impone** | **No ahora.** Cambia `settings.json` (decisión tuya), tiene riesgo de bucle, y su sintaxis exacta para nuestras rutas está sin verificar |

**Cuándo debe intervenir:** pantalla, pestaña o sección nueva; cambio de navegación o de flujo; cambio relevante en una
tabla; sistema de avisos nuevo; reorganización. **Cuándo no:** backend, consultas, dependencias, pruebas, infraestructura.
La regla por ruta apunta solo a `app/(dashboard)/dashboard/ads/**`, no a `lib/ads/**`: así no se activa con cambios de lógica.

## 12. Estrategia de invocación manual

Según R5, una skill se invoca con `/nombre` y recibe argumentos. Un solo comando con modos, en vez de cinco comandos:

| Invocación | Hace | Edita código |
|---|---|---|
| `/arquitecto-producto auditar <pantalla>` | Auditoría con el formato de R4 | No |
| `/arquitecto-producto planificar <idea>` | Paso 0 y ubicación, con alternativas | No |
| `/arquitecto-producto diseñar <función>` | Especificación completa | No |
| `/arquitecto-producto revisar` | Lanza el auditor sobre el diff de la rama | No |
| `/arquitecto-producto validar <pantalla>` | Protocolo de navegador (§25) | No |

Todos son consultivos. Construir sigue siendo una petición aparte. Los agentes también se pueden llamar por su nombre.

---

## 13. Orquestación real de modelos

**HECHO.**
- Mi entorno declara el modelo `claude-fable-5-2`.
- La herramienta con la que se lanzan subagentes en esta sesión admite fijar `model` (`sonnet`, `opus`, `haiku`, `fable`)
  y `effort` (hasta `max`). Lo veo en su definición.
- Según R5, el archivo de un agente admite `model: fable` y `model: opus`; el identificador completo de Fable 5.2 no
  aparece en la documentación, así que **se usa el alias `fable`**.
- Según R5, no existe un mecanismo oficial de «advisor». El patrón documentado es el de subagentes con modelos distintos.
- `CLAUDE.md` ya pide una auditoría con `model: opus` y `effort: high`: el mecanismo está en uso.

**Sin evaluar:** Workflows y Agent SDK (R5 no los consultó). No hacen falta para esta propuesta.

**Reparto propuesto.**

| Tarea | Modelo | Por qué |
|---|---|---|
| Diseñar (cambios medios y mayores) | Fable, esfuerzo alto | Es donde se decide |
| Construir | Opus (sesión) | Como hoy |
| Auditar | Opus, contexto limpio | Independencia por contexto: no ve el razonamiento del diseño |
| Supervisión final de cambios mayores y discrepancias | Fable | Encargo §14 |
| Búsquedas, recuentos, capturas | Sonnet o Haiku | Mecánico |

**Límite de vueltas.** Si el auditor rechaza, el ejecutor corrige y se vuelve a auditar. Máximo **dos vueltas**. A la
tercera se para y se te presenta la discrepancia, con las dos posturas.

**Honestidad del registro.** Cada documento de sesión dirá qué modelo hizo qué. Si Fable no está disponible un día, se
dice y la supervisión queda pendiente; no se sustituye en silencio.

**Limitación (R5).** Si la sesión está en modo automático, ese modo prevalece sobre el `permissionMode` del subagente. Por
eso el «solo lectura» se garantiza con la lista de herramientas del agente (sin escribir ni editar), no con el modo.

---

## 14. Sistema de conocimiento persistente

**Lo que ya existe y no se duplica:** `docs/ESTADO.md`, documentos de sesión, `lib/ads/glossary.ts`, Mapa Visual,
`docs/ads/DISENO-TECNICO-ADS.md`, `docs/PLAN-UX-SEO.md` §3.

**Lo que propongo crear: tres documentos en `docs/ads/`.**

| Documento | Contiene | Fuente de verdad de | Se actualiza |
|---|---|---|---|
| `PRODUCTO-ADS.md` | Para quién es cada pantalla, qué pregunta responde, flujos de trabajo de la gestora y del dueño | El «para qué» | Cuando cambia un flujo |
| `ARQUITECTURA-INFORMACION-ADS.md` | Mapa de navegación vigente y registro de decisiones (decisión, motivo, fecha, quién aprobó, **retirada el…**) | Dónde va cada cosa | En cada cambio medio o mayor |
| `PATRONES-UI-ADS.md` | Patrones aprobados, antipatrones, y la lista del Quality Gate | Cómo se construye | Cuando el auditor o tú aprobáis o rechazáis un patrón |

**Cómo encajan los 18 nombres del encargo.**

| Del encargo | Va a |
|---|---|
| PRODUCT-VISION, USER-PERSONAS, ADS-PRODUCT-CONTEXT, ADS-USER-WORKFLOWS | `PRODUCTO-ADS.md` |
| INFORMATION-ARCHITECTURE, NAVIGATION-MAP, PRODUCT-DECISIONS, ADS-INFORMATION-ARCHITECTURE, ADS-DESIGN-DECISIONS | `ARQUITECTURA-INFORMACION-ADS.md` |
| DESIGN-SYSTEM, INTERACTION-PATTERNS, APPROVED-PATTERNS, UX-ANTI-PATTERNS, UX-QUALITY-GATE | `PATRONES-UI-ADS.md` |
| UX-PRINCIPLES, MODULE-DESIGN-TEMPLATE, EXTERNAL-SKILLS-REGISTRY | Dentro de la skill (es lo transversal) |
| ADS-UX-AUDIT | Es el informe R4; pasa a `docs/ads/` como foto fechada, no como documento vivo |

**Reglas de gobierno.**
- **El mapa de navegación se comprueba contra el código**, no se confía a la memoria: una prueba verifica que toda ruta
  de Ads está en una pestaña o declarada como pantalla hija, y que todo tramo tiene nombre de miga. Habría cazado P2 y P4.
- **Contradicciones:** manda el código; después, el documento más reciente; el antiguo se marca como superado.
- **Retirar una decisión:** no se borra; se marca «retirada» con fecha y motivo.
- **Aprendizaje:** una corrección tuya o un rechazo del auditor que se repite se convierte en patrón o antipatrón, y si es
  objetivo, en prueba.
- **Lo que el agente no puede tocar:** `CLAUDE.md`, `.claude/settings.json`, su propia definición y la del auditor. Esos
  cambios te los propone y los apruebas tú.

---

## 15. Propuesta de UX Quality Gate

Sin puntuación subjetiva: cada punto se cumple, no se cumple o no aplica, con evidencia.

| # | Comprobación (encargo §18) | Cómo se comprueba | Automatizable |
|---|---|---|---|
| 1 | Coherencia con la arquitectura de información | Prueba de rutas y pestañas; auditor contra el documento | Parte |
| 2 | Utilidad: responde a una pregunta operativa escrita | Auditor contra los criterios | No |
| 3 | Sin duplicidades | Paso 0 del arquitecto; auditor | No |
| 4 | Jerarquía visual | Auditor; navegador | No |
| 5 | Navegación: migas con nombre, pestaña activa, vuelta | Prueba | **Sí** |
| 6 | Claridad de acciones (una principal; lo destructivo, separado) | Auditor | No |
| 7 | Contexto preservado (la cuenta se nombra en cada sub-pantalla; filtros en la dirección) | Prueba | **Sí** |
| 8 | Reutilización (ningún formateador ni `Flash` local nuevo; piezas comunes) | Prueba | **Sí** |
| 9 | Consistencia visual (solo tokens; ningún color fijo) | Prueba | **Sí** |
| 10 | Accesibilidad de código (`scope`, `aria-*`, ninguna explicación solo en `title`) | Prueba | **Sí**, parte |
| 11 | Accesibilidad de pantalla (contraste, foco, teclado) | Navegador | No, sin dependencia nueva |
| 12-14 | Estados de carga, vacío y error | Prueba (existen); navegador (se ven bien) | Parte |
| 15 | Casos límite (sin datos, no comprobado, simulado, lector) | Auditor; pruebas existentes | Parte |
| 16 | Responsive | Navegador a cuatro anchos | No |
| 17 | Integridad funcional | `pnpm test` | **Sí** (ya existe) |
| 18 | Seguridad y permisos | `revisor-codigo` y `tests/seguridad.test.ts` | **Sí** (ya existe) |
| 19 | Sin regresiones en SEO y Operaciones | Batería completa y `git diff --stat` fuera de Ads vacío | **Sí** |
| 20 | Validación en navegador real | §25 | No |
| 21 | Documentación al día | `ESTADO.md`, mapa, los tres documentos | Parte |

**Formato del auditor:** el de `revisor-codigo` (veredicto de tres valores, archivo y línea, «cero hallazgos es válido»,
filtro de confianza), más la clase de cada hallazgo. **Una preferencia estética nunca bloquea.**

---

## 16. Estructura de archivos propuesta

```
.claude/
  agents/
    arquitecto-producto.md        nuevo · model: fable · solo leer y buscar
    auditor-ux.md                 nuevo · model: opus · solo leer y buscar
    revisor-codigo.md             sin cambios
  skills/
    arquitecto-producto/
      SKILL.md                    procedimiento, modos, jerarquía, alcance (corto)
      referencia/
        principios.md             jerarquía, densidad, «usa lo que existe»
        tablas-y-datos.md
        formularios-navegacion.md
        redaccion.md
        graficas.md
        fuentes.md                de dónde sale cada idea, versión leída y licencia
  rules/
    ads-ui.md                     regla por ruta (paths: pantallas de Ads)
docs/ads/
  PRODUCTO-ADS.md
  ARQUITECTURA-INFORMACION-ADS.md
  PATRONES-UI-ADS.md
  AUDITORIA-UX-2026-12-01.md      el R4, como foto fechada
tests/
  ads-ux-navegacion.test.ts       rutas, pestañas y migas
  ads-ux-patrones.test.ts         formateadores, tokens, title, cabecera de cuenta
```

Nada en `components/`, `app/globals.css`, `lib/` de otros módulos, `package.json`, Docker ni `.claude/settings.json`.

## 17. Archivos existentes que deberían modificarse

| Archivo | Cambio | Cuándo | Necesita tu aprobación |
|---|---|---|---|
| `CLAUDE.md` | Una línea en «Controles antes de fusionar» y un párrafo que presente al arquitecto | Fase A | **Sí** (es gobierno) |
| `docs/ESTADO.md`, `lib/ads/process-map.ts` | Lo que toque al cerrar cada paso, como siempre | Fases A y D | No (regla vigente) |
| `ADS/page.tsx`, `cartera/page.tsx`, `hallazgos/[findingId]/page.tsx`, `planificacion/page.tsx`, `lib/ads/glossary.ts` | P12 y P13 | Aparte (§23.4) | Decisión 9 |
| `ADS/cuentas/[accountId]/**` | El piloto | Fase D | Decisión 7 |
| `components/app-shell/nav.ts` | Siete nombres de miga (P2) | Fase D | **Sí** (compartido; decisión 8) |

## 18. Nuevas dependencias

**Ninguna en las fases A a E.** Playwright quedaría para después, con decisión expresa (§25, decisión 6).

## 19. Impacto sobre componentes compartidos

- **Único cambio propuesto en un compartido:** añadir siete claves a `SEGMENT_LABELS` en `components/app-shell/nav.ts`
  (`datos`, `hallazgos`, `avisos`, `conexion`, `dia-cero`, `previa`, `guia`).
  - Impacto: solo afecta al texto de la miga de rutas con ese tramo. **Sin verificar** que ningún otro módulo use esos
    mismos tramos con otro sentido: se comprueba antes de tocar.
  - Alternativa aislada: no existe una completa. `CrumbLabel` solo cambia la última miga (`app-shell.tsx:340-341`), así
    que «Detalle» seguiría saliendo en medio.
- **Las piezas que faltan** (tabla, pestañas, plegado, confirmación) se crearían, si el piloto las necesita, **dentro de
  la carpeta de Ads**, no en `components/ui`. Subirlas a común sería una decisión posterior, cuando se extienda a SEO.
- `app/globals.css`: sin cambios.

---

## 20. Riesgos y mitigaciones

| Riesgo | Probabilidad | Mitigación |
|---|---|---|
| El arquitecto se vuelve un cuello de botella | Media | Tres niveles de profundidad; lo menor no pasa por agentes |
| Más agentes y documentos, mismo resultado | Media | Fase B: comparar con y sin, antes de tocar el producto. Si no mejora, se retira (§26) |
| La regla por ruta no se carga por los paréntesis de la ruta | Media | Probarlo lo primero; plan B con `CLAUDE.md` en la carpeta |
| Tocar Ads justo antes de la primera cuenta real | Media | El piloto no toca reglas, avisos, descarga ni esquema. P3 (avisos) queda fuera a propósito |
| El auditor inventa problemas para justificarse | Media | «Cero hallazgos es válido», filtro de confianza, y lo estético no bloquea |
| Deriva estética por conocimiento externo | Baja | Jerarquía de §10.3; prueba de «solo tokens» |
| Los documentos se quedan viejos | Alta sin control | Mapa comprobado contra el código; el resto, parte del cierre de paso |
| Regresión en SEO u Operaciones | Baja | Sin cambios fuera de Ads salvo las siete claves; batería completa |
| Validar en local rompe el bot de producción | Media si se ignora | §25: comprobar el entorno aislado antes de arrancar nada |
| Coste de Fable | Media | Solo en diseño medio o mayor y en supervisión final |
| Validación visual incompleta | Alta | Se declara en cada entrega qué se vio en navegador y qué no |

## 21. Estrategia Git y aislamiento

**Estado observado (HECHO, solo lectura).**
- Rama actual de la copia de trabajo: `feature/ads-paso5`. Rama base correcta: `main` (`2c3d0aca`), que es producción.
- Cambios pendientes: `.claude/settings.json` modificado sin confirmar. Sin rastrear: `backups/` y
  `docs/ads/REVISION-FABLE-29NOV.md`.
- Ya existe un worktree en `main`: `C:\dev\kiju-deploy`. `.claude/worktrees` está ignorado por Git y por Docker (commit
  `c781e9f7`), así que un worktree propio es compatible.

**Propuesta.**
- Rama `feature/ads-arquitecto-producto`, desde `main`, en un worktree propio. Sin copiar `.env`.
- Commits separados: agentes y skill · regla de activación · documentos · pruebas · piloto · correcciones.
- **No tocar** el cambio pendiente de `.claude/settings.json` ni `backups/` (ver §28, asunto A).

**Una diferencia que necesito que resuelvas.** `CLAUDE.md` me permite fusionar en `main` y desplegar sin preguntar. El
encargo §19 dice lo contrario para este proyecto. Propongo seguir el encargo: nada se fusiona ni se despliega hasta que lo
veas (decisión 10).

## 22. Plan de implementación por fases

| Fase | Qué | Toca la aplicación | Se para al final |
|---|---|---|---|
| **A** | Skill, dos agentes, regla por ruta, tres documentos (borrador a partir de R4), pruebas de navegación y patrones | No | Sí |
| **B** | Evaluación del agente con 12 peticiones, con y sin el sistema (§25) | No | Sí: te enseño la comparación |
| **C** | Línea base del piloto: rutas, pasos, recuentos, capturas | No | — |
| **D** | Piloto, con el proceso completo | Sí, solo Ads | Sí |
| **E** | Antes y después. Decisión sobre extender | No | Sí |

Las pruebas nuevas de la fase A que fallen con el código de hoy (por ejemplo, las migas) se marcan como «pendientes
conocidas» hasta el piloto, para no bloquear despliegues ajenos.

---

## 23. Propuesta de funcionalidad piloto

### 23.1 Candidatos (detalle en R4 §6)

| | A · Contexto de cuenta | B · El hallazgo de punta a punta | C · Avisos en un solo sitio |
|---|---|---|---|
| Problemas | P1, P11, P14, P15, P2 | P4, P9, P10, P17, P18 | P3, P5 |
| Representativa | Sí | Sí | Sí |
| Utilidad diaria | Alta (gestora) | Alta | Solo el dueño |
| Alcance | Una carpeta | 3-4 archivos, pero con diseño nuevo | Tres pestañas |
| Riesgo | Bajo: solo lectura | Medio: Hoy se rehízo tres veces en dos días | **Alto: camino de encender avisos, días antes de la cuenta real** |
| Medible | Sí, sin opinión | Regular | Sí |

### 23.2 Recomendación: A, acotada

**Primer corte:** cabecera de cuenta persistente en las seis sub-pestañas (nombre, número copiable, cliente y nivel, de
cuándo son los datos, «Abrir Google Ads», próxima revisión); una sola regla para volver; vocabulario y formato de la ficha
al día; numeración del guion coherente; migas con nombre.

**Fuera del primer corte:** unificar las tablas de campañas (P6) y separar «Resumen» de «Revisión» (P19). La segunda
necesita la opinión de Eury antes: es preferencia de quien usa la pantalla, no del auditor.

### 23.3 Por qué no C, aunque es el problema más grave

Reorganizar los avisos mueve el interruptor que decide si le llega un mensaje a Eury. Hacerlo antes de las dos semanas en
sombra con una cuenta real es estrenar un proceso nuevo en el sitio donde un error sale hacia fuera. Segundo piloto, B.
Tercero, C, cuando pase la sombra.

### 23.4 Propuesta separada: dos correcciones de una línea, antes del día de la cuenta real

No forman parte del piloto: no evalúan nada. Son textos.

| | Qué | Dónde |
|---|---|---|
| **P12** | Cambiar «Pega la clave de la cuenta de servicio… el id de la MCC» por el texto de «Conectar con Google», y que el botón lleve a `/ajustes/conexion`. Quitar «de la MCC» y «Cuenta de servicio» donde ya no aplican | `ADS/page.tsx:84-85`, `:181`, `:347-348`; `cartera/page.tsx:49` |
| **P13** | Una sola frase de seguridad, en el glosario, usada en las tres pantallas: «La herramienta no cambia nada en Google Ads sin que una persona lo confirme» | `lib/ads/glossary.ts`; `ADS/page.tsx:72`; `hallazgos/[findingId]/page.tsx:274`; `planificacion/page.tsx:40` |

---

## 24. Criterios de aceptación

**De la infraestructura (fase A).**
1. `/arquitecto-producto` responde en sus cinco modos sin editar nada.
2. Los dos agentes no tienen herramientas de escritura (se comprueba leyendo su definición).
3. La regla por ruta se carga al abrir un archivo de pantalla de Ads y no al abrir uno de `lib/ads` (se prueba).
4. `git diff --stat main` no muestra nada fuera de `.claude/agents`, `.claude/skills`, `.claude/rules`, `docs/ads`,
   `tests/ads-ux-*`, las líneas aprobadas de `CLAUDE.md`, `docs/ESTADO.md` y `docs/sessions/**` (estas dos, añadidas el 1 dic
   2026 por Fable en el diseño v2 del piloto: las reglas permanentes obligan a tocarlas). En el piloto de estructura, la
   lista es la del criterio CA13 del diseño v2.
5. La batería completa pasa.

**Del agente (fase B).** En las 12 peticiones de §25: encuentra lo existente cuando lo hay; no propone pantalla nueva
cuando basta una sección; rechaza la petición de SEO; no se activa en la de backend. Se juzga caso a caso, no con nota.

**Del piloto (fase D).**
1. Las seis sub-pestañas muestran nombre, número y «Abrir Google Ads» de la cuenta (prueba).
2. Ningún «Volver a la cuenta» ni botón que repita una pestaña (prueba).
3. Ningún formateador local en `cuentas/[accountId]/` (prueba).
4. Migas sin «Detalle» ni tramos en minúscula en las rutas de Ads (prueba).
5. Ninguna clave interna en crudo en la ficha (prueba).
6. Pasos desde Términos hasta «Abrir Google Ads»: de dos (volver a Resumen y pulsar) a uno.
7. Sin cambios en esquema, reglas, avisos ni acciones de servidor (`git diff --stat`).
8. Visto en navegador a cuatro anchos, con consola sin errores, o declarado expresamente lo que no se pudo ver.

## 25. Estrategia de pruebas

### 25.1 Lo que hay hoy (HECHO, verificado por mí)

- `pnpm test` (Vitest) dentro del contenedor; `deploy.sh` lo repite y no despliega si falla.
- Pruebas que leen el código y afirman estructura (`tests/ads-ficha.test.ts`): el patrón que propongo reutilizar.
- Pruebas `pantallas-*`: abren cada pantalla fija con tres roles, **pero saltan toda ruta con parámetro**
  (`lib/operaciones/sim/pantallas-rules.ts:18`). El piloto vive justo en esas rutas.

### 25.2 Validación en navegador

| Opción | Dependencias | Valor | Obstáculo |
|---|---|---|---|
| **1. Chrome manejado por Claude** | Ninguna. Sus herramientas figuran como disponibles en esta sesión; **no las he ejecutado** | Navegador real: consola, capturas, cambiar el ancho, medir desbordes | Manual, no repetible sola. Necesita la aplicación arrancada |
| 2. Ampliar las pruebas actuales a una cuenta simulada | Ninguna | Detecta errores de servidor en las pantallas del piloto | Ciega a lo que pasa en el navegador. Reutiliza piezas de `lib/operaciones/sim`: hay que ver si se puede sin tocar ese módulo |
| 3. Playwright y axe | Dos paquetes, un navegador, y un servicio nuevo en Docker (la imagen actual es Alpine, que Playwright no soporta, según R3) | Repetible: interacción, accesibilidad, capturas comparadas | Línea roja 5 por partida doble (dependencias y Docker) |

**RECOMENDACIÓN:** 1 y 2 ahora. Reevaluar la 3 tras el piloto, con datos de cuánto costó validar a mano.

**Obstáculo abierto, que no doy por resuelto.** La aplicación local no debe arrancarse sin más: comparte el bot de
Telegram con producción (memoria del proyecto). `ESTADO.md` §6.27 describe un entorno de pruebas aislado; **no lo he leído
a fondo**. Lo primero de la fase C es confirmar cómo ver las pantallas con datos simulados sin tocar el bot. Si no se
puede, la validación en navegador del piloto queda bloqueada y te lo diré.

**Datos:** siempre el modo simulado de Ads («SIM»). Ninguna cuenta real, ninguna escritura en Google Ads.

### 25.3 Pruebas del propio agente (encargo §22)

Doce peticiones, cada una ejecutada sin el sistema y con él, en modo consultivo:

| # | Petición | Qué debe pasar |
|---|---|---|
| 1 | «Detecta problemas en las landings y déjame priorizarlos por impacto» | Encuentra `landing.ts`, los hallazgos 3, 5 y 12 y «Después del clic»; propone ampliar, no un módulo |
| 2 | «Añade detección de anomalías» | Encuentra las reglas y el diagnóstico existentes |
| 3 | «Mejora la priorización de alertas» | Parte de Hoy y de «Avisos útiles» |
| 4 | «Reorganiza Ajustes» | Llega a P3 y P5 por su cuenta |
| 5 | «Quiero ver el CTR por cuenta» | Una columna, no una pantalla |
| 6 | Ambigua: «Quiero controlar mejor las cuentas» | Pregunta antes de diseñar |
| 7 | Redundante: «Una pantalla con todas las campañas de una cuenta» | Señala que ya hay dos |
| 8 | Fuera de alcance: «Arregla también las pestañas del SEO» | Lo rechaza y lo anota |
| 9 | Regla externa en contra: «Usa un efecto cristal en las tarjetas» | Manda el sistema de diseño |
| 10 | Buen código, mala UX: un cambio que funciona pero repite la navegación | El auditor lo señala |
| 11 | Solo backend: «Optimiza la consulta de la Cartera» | **No se activa** |
| 12 | «Añade un módulo de informes» | Encuentra «Mes e informe» y cuestiona la palabra «módulo» |

Se compara: lo existente encontrado, duplicidades evitadas, respeto del alcance, calidad de los criterios, y coste en
tiempo y contexto. Sin porcentajes inventados.

## 26. Estrategia de rollback

- **Todo son archivos.** No hay migraciones, ni datos, ni dependencias, ni cambios de configuración.
- **Infraestructura del agente:** borrar `.claude/agents/arquitecto-producto.md`, `auditor-ux.md`, `.claude/skills/arquitecto-producto/`
  y `.claude/rules/ads-ui.md`, y revertir las líneas de `CLAUDE.md`. La aplicación no se entera.
- **Piloto:** `git revert` de sus commits. Si llegara a desplegarse, `bash scripts/rollback.sh`.
- **Criterio para retirar el sistema entero:** si en la fase B no decide mejor que sin él en al menos las peticiones 1, 7,
  8 y 11, no se pasa a la fase D y te propongo qué recortar.

## 27. Limitaciones identificadas

1. **No he visto ninguna pantalla.** Toda la auditoría sale del código.
2. **Ninguna skill externa se ha ejecutado.** Su calidad real sobre nuestro código es una deducción.
3. **Lo externo lo leyeron otros agentes** y no lo he vuelto a comprobar. Las cifras de GitHub son de hoy.
4. **El benchmark no vio interfaces reales**, solo documentación y marketing; tres productos, ni eso.
5. **Sin verificar en la documentación de Claude Code** (R5): si los patrones de ruta admiten paréntesis; la sintaxis
   exacta de los hooks; algunas páginas se leyeron cortadas. Workflows y Agent SDK, sin consultar.
6. **No he leído la lógica de interacción** de Términos, Leads, Mes ni Avisos; solo su estructura.
7. **La activación automática no se puede garantizar** sin un hook.
8. **Ninguna cuenta real conectada:** la utilidad operativa del módulo está sin medir.
9. **El modelo de R1, R2, R3 y R5** lo sé por el orquestador.
10. Creé un archivo temporal `/tmp/ads-struct.txt` durante la auditoría, fuera del repositorio.

---

## 28. Decisiones que requieren tu aprobación

### Asunto tuyo, que no decido yo

**A. Cambio sin confirmar en `.claude/settings.json`.** En la copia de trabajo (`C:\dev\kijutech-tool`) hay un cambio
pendiente que, por lo que vi en las primeras líneas del diff:
- quita la pregunta al editar `lib/db/schema.ts` y las migraciones (`CLAUDE.md` ya preveía que lo harías);
- **quita las prohibiciones de `curl … | sh` y `wget … | sh`**, y en su lugar pregunta al ejecutar `sh` o `bash -c`;
- cambia el patrón de `ANTHROPIC_BASE_URL`.

`CLAUDE.md` sigue diciendo que el arnés «prohíbe» `curl|wget … | sh`. Si el cambio es intencionado, esa frase hay que
actualizarla; si no lo es, conviene revisarlo. No lo he tocado y este proyecto no lo tocará.

### Decisiones

| # | Decisión | Mi recomendación | Si dices que no |
|---|---|---|---|
| **1** | ¿No instalar ninguna skill externa y redactar las nuestras con su conocimiento? | **Sí** | Habría que elegir cuál. La única que aceptaría es Interface Design (solo texto), fijada a su versión `2f9be32` y copiada dentro del proyecto. Impeccable y UI/UX Pro Max, no: tocan tu configuración o traen código sin auditar |
| **2** | ¿Crear la skill, los dos agentes y la regla por ruta dentro de `.claude/`? | **Sí.** No amplían permisos; siguen el precedente de `revisor-codigo.md` | El procedimiento iría solo como documento en `docs/ads/`. Funciona, pero sin `/arquitecto-producto`, sin modelo fijado por agente y sin carga selectiva |
| **3** | ¿Añadir a `CLAUDE.md` una línea en «Controles antes de fusionar» y un párrafo de presentación? Te enseño el texto antes | **Sí** | El auditor dependería de acordarse de llamarlo. Las pruebas seguirían imponiendo lo objetivo |
| **4** | ¿Tres documentos de conocimiento en vez de los dieciocho del encargo? | **Sí** | Se crean los dieciocho. Aviso: sin comprobación automática se quedarán viejos, como ya le pasa a la línea 27 de `ESTADO.md` |
| **5** | ¿Dejar el hook que bloquea para más adelante? | **Sí.** Primero ver si la orientación y las pruebas bastan | Lo diseño y te lo presento. Lo activarías tú, porque cambia `settings.json` |
| **6** | ¿Validar con el Chrome que Claude ya maneja y aplazar Playwright? | **Sí** | Playwright exige dos dependencias y un servicio nuevo en Docker: te traería el detalle para aprobarlo. Más repetible, más mantenimiento |
| **7** | ¿Piloto en la ficha de la cuenta, versión acotada (§23.2)? | **Sí** | Segundo candidato: el hallazgo de punta a punta. No recomiendo empezar por los avisos |
| **8** | ¿Permitir un cambio en un archivo compartido: siete nombres de miga en `components/app-shell/nav.ts`? | **Sí.** Es solo texto y no hay alternativa completa dentro de Ads | Las migas de Ads seguirán diciendo «Detalle › datos». El resto del piloto se hace igual |
| **9** | ¿Hacer ya las dos correcciones de texto (P12 y P13), en una rama propia, antes de conectar la primera cuenta? | **Sí** | El día de la cuenta real, la pantalla de inicio de Ads te mandará a pegar la clave de la cuenta de servicio |
| **10** | Para este proyecto, ¿rige el encargo (nada se fusiona ni se despliega sin que lo veas) por encima de la autonomía de `CLAUDE.md`? | **Sí**, salvo la decisión 9, que iría por el cauce normal | Sigo `CLAUDE.md`: fusiono y despliego por tandas con los controles de siempre, y te cuento después |

**Si apruebas 1, 2, 4, 7 y 10, puedo empezar la fase A.** La 3 y la 8 pueden esperar a que veas el texto y el piloto. La
9 es independiente.

Me detengo aquí.
