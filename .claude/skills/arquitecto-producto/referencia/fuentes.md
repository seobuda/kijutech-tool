# Fuentes, versiones y licencias

Registro de la skill `arquitecto-producto` (decisión 1 de Enric, 1 dic 2026: **no se instala ninguna skill externa**; su
conocimiento se redacta de nuevo, en español y adaptado, citando de dónde sale).

**Ningún texto de estas referencias está copiado de una fuente externa.** Son ideas y buenas prácticas reescritas con
nuestras palabras y aterrizadas en este repositorio. Las buenas prácticas no tienen dueño y casi todas remiten a fuentes
públicas primarias (WCAG, WAI-ARIA APG, GOV.UK, Nielsen); aun así se atribuye por cortesía y trazabilidad. Si algún día se
copia un fragmento literal de una fuente Apache-2.0, hay que conservar su aviso de licencia y marcar que se ha modificado;
de una MIT, conservar el aviso de copyright.

Los repositorios externos los leyeron otros agentes en la fase 1 (informes R1, R2 y R3, en solo lectura y sin instalar
nada). Las versiones (SHA) y licencias son las que anotaron esos informes el 1 dic 2026; **no se han vuelto a comprobar**.

## 1. Repositorios evaluados

| Fuente | Versión evaluada (SHA, fecha) | Licencia | Leído en | Qué ideas se tomaron | Dónde están |
|---|---|---|---|---|---|
| Interface Design (`Dammyjay93/interface-design`) | `2f9be3206855bcb2d1d0af262c8bae25cba6658d` (20 jun 2026) | MIT | R1 §1 | Jerarquía por peso y color antes que tamaño, un punto focal, densidad fijada, «usa lo que existe» (nativo → primitiva → a mano; sistema → componente → token), estados obligatorios, revisión con lentes y gravedad y filtro de «gusto, no defecto», memoria de decisiones con motivo y fecha | `principios.md` §4-§6; agente `auditor-ux` (filtro); registro de decisiones de `docs/ads/ARQUITECTURA-INFORMACION-ADS.md` |
| UI/UX Pro Max (`nextlevelbuilder/ui-ux-pro-max-skill`) | `8dcc92c1970fa40d204dcdcce42bda9862371501` (30 nov 2026) | MIT en la raíz; Apache-2.0 en la subcarpeta `ui-styling`; un aviso no comercial citado en un issue. **Ambigua por partes: no se copia nada** | R1 §2 | Reglas de formularios (error junto al campo, conservar lo escrito, no validar antes de tiempo, resumen de errores, guarda de cambios), navegación (pestaña activa, migas, estado al volver, enlace profundo, separar lo destructivo, foco al cambiar de ruta), gráficas (tipo según la pregunta, tarta con pocas categorías, tabla alternativa, agregar volúmenes grandes, contraste) y la idea «documento maestro + excepciones» | `formularios-navegacion.md` §1-§3; `diseno-visual/referencia/graficas.md`; `docs/ads/PATRONES-UI-ADS.md` |
| Impeccable (`pbakaus/impeccable`) | `e133001fee028d577d3640aecc107f4d6805cf34` (30 nov 2026) | Apache-2.0 (y un archivo MPL-2.0 en su extensión) | R2 §1 | Modo «operar» para herramientas (previsibilidad antes que expresión, acento solo para acción y estado, esqueleto antes que indicador, modal no como primera opción), auditoría que documenta sin arreglar con gravedad y `archivo:línea`, evaluación aislada del razonamiento del diseño, lista de «rechazar» recortada para un panel | `principios.md` §3; skill `auditoria-ux` (contexto limpio, formato); modo `revisar` de `SKILL.md` |
| Claude Design Skills (`richhemsley3/claude-design-skills`) | `1185d0d84974eaed6e927b953243c96754de02b6` (27 abr 2026, commit único) | MIT | R2 §2 | Preguntas previas de arquitectura de información, límites orientativos de navegación (pestañas, elementos, grupos), patrones de gestión de datos (maestro-detalle, filtros, lote, histórico), entregable flujo + inventario de pantallas + estados | `formularios-navegacion.md` §4-§5; `tablas-y-datos.md` §8; modo `diseñar` de `SKILL.md` |
| frontend-design de Anthropic (`anthropics/claude-plugins-official`, `plugins/frontend-design`) | `0fbfda5a91f4adc311daca25acc99132f40f0b6e` (copia idéntica en `anthropics/skills@e4bb5d960d87126ff3b3a8af1a104b7db67560ba`) | Apache-2.0 | R2 §3 | Redacción de interfaz (nombrar lo que se gestiona, verbos concretos, la acción conserva su nombre, errores sin disculpas, vacío que invita, mayúscula inicial) y el ciclo plan → revisar contra el encargo → construir → criticar | `contenido-interfaz/referencia/redaccion-base.md` §1; modos `planificar`/`diseñar` → `revisar` |

**Descartado de esas fuentes** (motivo en el informe §9): instalar cualquiera de ellas; el generador de «sistemas de
diseño» de UI/UX Pro Max (devuelve patrones de landing para un panel); hooks, binario, cuenta y telemetría de Impeccable;
el «pipeline» de 9 etapas con autocorrección de Claude Design Skills; la búsqueda de «firma» o «riesgo estético»; los
valores de un sistema de diseño ajeno que arrastra Claude Design Skills.

## 2. Benchmark de productos (R3)

Leído a partir de documentación pública y páginas de producto, **no de interfaces reales**. Patrones candidatos (se evalúan
caso a caso; ninguno está aprobado): acción en lote sobre hallazgos reversibles (Datadog), atajos de teclado en la bandeja
(Linear), histórico por entidad (Sentry), volver con el filtro intacto desde el detalle (Stripe), agrupar avisos iguales de
varias cuentas (Grafana; ya existe en el diagnóstico como «causa común»).

Fuentes de R3: docs.sentry.io/product/issues/states-triage · docs.datadoghq.com/monitors/manage · grafana.com/docs/grafana/latest/alerting/fundamentals/notifications ·
linear.app/docs/triage · linear.app/docs/display-options · docs.stripe.com/dashboard/basics · opteo.com · adalysis.com/features ·
optmyzr.com/products. Consultadas el 1 dic 2026.

## 3. Fuentes primarias a las que remiten las reglas

WCAG 2.2 (contraste, foco, objetivos táctiles, errores), WAI-ARIA Authoring Practices (pestañas, tablas ordenables,
migas), GOV.UK Design System (formularios y mensajes de error), heurísticas de Nielsen. Cuando una regla se discuta, se
acude a la fuente primaria, no al repositorio que la resumió.

## 4. Lo nuestro (manda sobre todo lo anterior)

| Fuente | Qué aporta |
|---|---|
| `CLAUDE.md` | Seguridad, líneas rojas, Regla de UX mínima, protocolo de decisión |
| `docs/PLAN-UX-SEO.md` §3 | Decisión → evidencia → cifra, honestidad estadística, «como mucho 4 cifras y una acción principal», un solo lenguaje visual |
| `docs/ads/AUDITORIA-UX-2026-12-01.md` | Problemas P1-P23, divergencias V1-V8, lo que funciona y se conserva |
| `.claude/agents/revisor-codigo.md` | Disciplina de revisión: filtro de confianza, `archivo:línea`, «cero hallazgos es válido», veredicto de tres valores |
| Revisiones de Fable (`docs/ads/REVISION-FABLE-*.md`) | Formato de hallazgo con identificador, línea, cambio exacto y prueba |
| `lib/ads/glossary.ts`, `lib/ads/format.ts` | Vocabulario y formato, vigilados por `tests/ads-idioma.test.ts` |
| `app/globals.css`, `components/ui/` | Tokens y piezas comunes |

## 5. Ampliación del 12 dic 2026

Las fuentes de contenido (NN/g, GOV.UK, Atlassian, Carbon, Polaris) y de diseño visual (Carbon, Atlassian, Cloudscape,
Linear, Few) están en `.claude/skills/contenido-interfaz/referencia/fuentes.md` y
`.claude/skills/diseno-visual/referencia/fuentes.md`. La recomendación de Anthropic sobre skills y subagentes, y la
investigación completa, en `docs/diseno/INVESTIGACION-SKILLS-DISENO-2026-12-12.md`.
