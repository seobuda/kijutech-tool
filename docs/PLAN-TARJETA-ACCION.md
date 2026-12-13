# Plan: de INFORMAR a EJECUTAR CON PERMISO (Tarjeta de Acción)

**Fecha:** 13 dic 2026 · **Estado:** PROPUESTA, sin código hasta que Enric la apruebe.
**Base:** inventario de lo construido (Fable 5.2, solo lectura) y la propuesta de Enric del 13 dic.
Plan escrito por Opus 5.5; auditoría independiente con Sonnet al final (§10).

---

## 0. En una frase

Más de la mitad del modelo ya existe, pero repartido en unas 10 tablas de propuesta con formas distintas. El plan **no
rehace nada**: pone encima un **sobre común** (la Tarjeta) al que cada fuente se adapta, una **configuración única de
niveles por tipo de tarea**, un **registro común con Deshacer** y una **bandeja** con el orden que pides. Se pilota con 4
tipos de tarea que ya tienen ejecutor o verificación, sin pedir ningún permiso de escritura nuevo.

---

## 1. Lo que ya tenemos (resumen del inventario)

| Pieza del modelo | Ya existe | Dónde | Falta |
|---|---|---|---|
| Propuesta con aprobación | Sí, en ~10 tablas | `ops_agent_actions`, `ads_term_proposals`, `ads_plan_items`, `ads_pause_proposals`, `ads_task_proposals`, `seo_plan_items`, `seo_jefe_proposals`, `est_suggestions`, `client_messages`, `web_operations` | Una forma común |
| Niveles de riesgo | Por **clase de acción** (leer, preparar, interno, enviar, gastar, publicar, borrar, nunca) con techo | `lib/core/action-classes.ts` | Nivel por **tipo de tarea de negocio** (N0-N3) en una sola configuración |
| Nivel editable por tipo | Solo Ads → ClickUp (`ads_task_rules.mode`: no / aprobación / automática) | `lib/ads` | Igual para todo |
| Promoción N1→N0 confirmada por humano | Sí, escalera de confianza (30 decisiones, 95 %; oferta los lunes; baja sola si se revierte) | `lib/operaciones/trust.ts` (interruptor `agencia_confianza`, apagado) | Que valga para cualquier tipo, no solo herramientas del agente |
| Aprobadores delegados con plazo | Sí | `lib/operaciones/approvals.ts` (apagado) | — |
| «Ver por qué» formativo | Sí en Ads (por qué importa + pasos, por tipo) | `lib/ads/finding-guide.ts`, `why-rules.ts` | Para SEO, Web, Operaciones; «cómo verificarlo» y «qué dato falta» |
| Confianza de la IA | Solo `est_suggestions` y `ads_findings` | | En el resto |
| «Ya lo hice (humano)» | Solo Ads (`hecho`, `lo_hago_yo`) | | En el resto |
| Registro antes/después + Deshacer | Ads-negativas (`ads_write_log` con operaciones inversas) y Web (copias del plugin) | `lib/ads/writes.ts`, `lib/web` | Uno común; `markReverted` de Operaciones solo marca, no deshace |
| Descarte con motivo → contexto | Estrategia (motivo tipado), Jefe SEO, términos de Ads, agentes (`agt_corrections` → reglas aprobadas) | `lib/agentes/learning` | Motivo tipado común y reinyección por cliente/departamento/tipo |
| Resultado medido | `ads_outcomes`, `interventions.outcome` | | Atarlo a la tarjeta |
| Bandeja única | «Para ti» agrega 13 fuentes | `lib/inicio/para-ti.ts` | El orden crítico → un clic → hecho por IA → historial, y los filtros |
| Anti «aprobar sin mirar» | Billete Preparar→Confirmar de Ads | | Medir tiempo hasta decidir; sin aprobación masiva en N2 |

---

## 2. Tres puntos de vista

**Arquitecto de software.** No migrar las 10 tablas a una: cada una tiene lógica propia probada (Ads tiene barreras de
escritura en pruebas, Web tiene copias y hashes). Un sobre común con adaptadores, como ya hace `registerApprovalSource`.
Riesgo: que el sobre y la fuente se desincronicen → la fuente sigue siendo la dueña del estado y el sobre se actualiza
desde ella en la misma transacción.

**Especialista SEO/PPC (quien revisa).** Lo que da miedo no es aprobar, es aprobar algo mal razonado. La explicación debe
salir de **datos reales** del caso (no un texto genérico) y decir dónde comprobarlo. En Ads, la IA nunca debe tocar la
cuenta sola: un error de negativa o de pausa cuesta leads el mismo día. En SEO on-page sí hay margen para N1 rápido.

**Seguridad, costes y producto.** Tres riesgos: (1) un N0 que escribe fuera sin que nadie lo vea; (2) explicaciones
formativas con IA en cada tarjeta = coste que crece con el volumen; (3) fatiga: si la bandeja tiene 200 tarjetas, se
aprueba sin mirar. Respuesta: N0 solo en clases internas o reversibles, explicaciones por **plantilla por tipo rellenada
con datos por código** (IA solo cuando la confianza es baja o se pide), y la bandeja enseña lo urgente primero, con tope.

---

## 3. Alternativas comparadas (modelo de datos)

| | A. Tabla única que sustituye a todas | **B. Sobre común + adaptadores (recomendada)** | C. Solo agregación al leer (como «Para ti») | D. No hacer nada |
|---|---|---|---|---|
| Qué es | Migrar las 10 tablas a `core_action_cards` | Tabla `core_action_cards` con los campos comunes, que apunta a la fila de origen (`source`, `source_id`); cada fuente tiene su adaptador | Cada pantalla junta las fuentes al pintar | — |
| Coste | Muy alto; migración destructiva (línea roja) | Medio; migraciones aditivas | Bajo | 0 |
| Riesgo | Rompe Ads (barreras de escritura), Web, el bot | Desincronía sobre/fuente (se evita escribiendo ambos en la misma transacción) | — | Las tarjetas siguen siendo 10 cosas distintas |
| Lo que se pierde | Meses de lógica probada | Nada | Registro común, métricas de tiempo hasta decidir, aprendizaje común, niveles comunes | El modelo entero |
| Veredicto | Descartada | **Elegida** | Descartada: no permite registro ni aprendizaje comunes | Descartada |

**Hipótesis:** con B, cualquier departamento entra al modelo escribiendo un adaptador (cómo se aplica, cómo se deshace,
cómo se explica), sin tocar su tabla. Cuestionada tres veces: (1) ¿cumple el objetivo final «Operaciones sustituye a un
humano con supervisión»? Sí: el nivel por tipo y la promoción son justo esa supervisión graduable. (2) ¿coste oculto a
semanas vista? Mantener los adaptadores; se limita con un contrato pequeño (5 funciones) y una prueba que obliga a que
cada tipo tenga adaptador. (3) ¿algo que ya tenemos y no usamos? Sí: `registerApprovalSource`, `trust.ts`,
`action-classes.ts` y `para-ti.ts` son el 60 % de B; el plan los extiende en vez de duplicarlos.

---

## 4. Modelo de datos propuesto (todo aditivo)

**`core_action_cards`** (el sobre; núcleo, sin dependencia de ningún módulo):
- `id`, `tenant_id`, `source` (p. ej. `ads.term`, `seo.finding`, `ops.agent_action`), `source_id`
- `task_type` (clave del catálogo de §5), `department`, `client_id`, `scope_label` (web / cuenta / proyecto)
- `problem` (1 línea), `solution` (1 línea: qué hará exactamente), `impact` (texto corto) + `impact_eur` / `impact_score`
  opcionales para ordenar
- `level` (N0-N3, copiado del catálogo al crear), `risk_class` (de `action-classes`), `confidence` (alta / media / baja) y
  `missing_data` (qué le falta a la IA si no es alta)
- `status`: `abierta`, `aplicada_ia`, `hecha_humano`, `descartada`, `deshecha`, `caducada`
- `discard_reason` (lista corta común) + `discard_note`; `explanation_flag` («explicación incorrecta o confusa»)
- `shown_at`, `decided_at`, `decided_by` (para medir el tiempo hasta decidir), `urgent_until`

**`core_task_types`** (la configuración de niveles, editable en el panel):
- `key`, `department`, `label`, `level` (N0-N3), `ceiling` (el máximo que permite su clase de acción: un tipo de clase
  enviar/gastar/publicar/borrar nunca baja de N1), `executor` (sí / no: si no hay ejecutor, «Aplicar (IA)» no aparece),
  `explain_template`, estadísticas para la promoción (decisiones, % aprobadas, reversiones).

**`core_action_log`** (registro común, obligatorio en N0 y N1):
- `card_id`, `actor` (ia / persona), `trigger`, `scope`, `before`, `after`, `undo` (lo que hace falta para deshacer),
  `undone_at`, `verify_status`. Ads y Web **siguen** con `ads_write_log` y sus copias: el registro común apunta a ellas
  (no se duplica la operación inversa).

**Contrato del adaptador** (cada fuente, en su módulo, registrado en el núcleo como hoy `registerApprovalSource`):
`toCard(row)`, `apply(card, actor)` (opcional), `undo(logEntry)` (obligatorio si hay `apply`), `markDoneByHuman(card)`,
`discard(card, reason)`, `explain(card)` → datos para la plantilla. El núcleo nunca importa un módulo (regla de
arquitectura): los módulos se registran en `wireApp()`.

**Motivos de descarte comunes:** ya hecho · no es un problema · no encaja con este cliente · el dato está mal ·
explicación confusa · ahora no (pospone) · otro (texto). Se guardan en la tarjeta y alimentan el aprendizaje existente
(`agt_corrections` → reglas que aprueba una persona), con la clave cliente + departamento + tipo.

---

## 5. Mapa departamento → tipos de tarea → nivel inicial

Criterio: **nadie empieza en N0 salvo lo interno y reversible.** Todo lo que escribe fuera empieza en N1 o N2.
Departamentos tal como están en la herramienta (`agt_departments`).

| Departamento | Tipo de tarea (fuente hoy) | Nivel inicial | Techo | Ejecutor hoy |
|---|---|---|---|---|
| **Paid Media (Google Ads)** | Negativa de término que come gasto (`ads_term_proposals`) | N1 | N1 (§6.90: solo humanos modifican Ads) | Sí, con billete y Deshacer |
| | Pausar/reanudar por landing caída (`ads_pause_proposals`) | N1 | N1 | Sí, apagado |
| | Hallazgo → tarea en ClickUp (`ads_task_rules`) | N1 | N0 (interno) | Sí |
| | Pujas, presupuestos, estructura de campañas | N2 | N2 | No (no hay escritura) |
| | Cambio ajeno en la cuenta, medición rota, cuenta que no sirve | N3 (aviso) | N3 | — |
| **SEO** | Hallazgo técnico verificable por rastreo (4xx, redirecciones, canonical, noindex, sitemap) → «Ya lo hice» + verificación en el siguiente rastreo | N1 | N1 | Verificación sí; ejecución no |
| | On-page: título/meta vacíos o duplicados, alt de imágenes | N1 | N0 cuando haya ejecutor probado | No (conector WP apagado y sin probar en real) |
| | Propuesta del plan de mejora (`seo_plan_items`) → encargo | N1 | N1 | Sí (crea encargo) |
| | Plan de servicio y estrategia del trimestre (`seo_jefe_proposals`) | N2 | N2 | — |
| | Contenido que ve el cliente (artículos, páginas) | N2 | N2 | Borrador en WP |
| | Sitio caído, hackeo, SSL a punto de caducar, DNS | N3 | N3 | — |
| **Web / WordPress** | Parche en la web de cliente (`web_operations`) | N2 | N2 (aprobación obligatoria hoy) | Sí, apagado y simulado |
| | Web propia de la agencia | N1 | N1 | Sí, apagado |
| | Borrar, dominios, DNS | N3 | N3 | — |
| **Operaciones** | Nota → encargos de ClickUp (`note_conversion`) | N1 | N0 | Sí (examen 90-100 %) |
| | Responder un bloqueo del equipo (`blocker_answer`) | N1 | N0 | Sí |
| | Respuesta de correo a cliente (`email_reply`, `client_messages`) | N2 | N2 (nunca sin aprobación) | Sí |
| **Cuentas / CRM (GoHighLevel)** | Lead que no llega, fuente sin datos | N3 | N3 | Solo lectura |
| **Estrategia** | Sugerencia del estratega (`est_suggestions`) | N2 | N2 | — |
| **Sistema** | Error técnico diagnosticado (`sys_error_*`) | N3 | N3 | — |
| **Informes** | Informe mensual listo para enviar | N2 | N2 | — |

---

## 6. Integraciones: lectura frente a escritura hoy

| Servicio | Hoy | Para pasar a N1/N0 haría falta |
|---|---|---|
| Google Ads | Lectura; escritura **construida y apagada** (negativas, deshacer, pausar, reanudar), siempre humana con billete | Encenderla (decisión de Enric) y mantener que la IA no escribe sola (§6.90). Pujas y presupuestos: no construido |
| WordPress (núcleo) | Solo crea entradas en borrador (usuario Colaborador) | — |
| WordPress (conector) | Escritura **construida, apagada y simulada**; nunca probada en un WP real | Prueba real en la web de Kijutech antes que en ninguna de cliente |
| GoHighLevel | Solo lectura | Nuevo permiso de escritura (línea roja: integración nueva) |
| Search Console, GA4 | Solo lectura (`readonly`) | No hace falta escribir |
| Business Profile | Permiso `business.manage` pedido, solo se lee | Responder reseñas: construir y aprobar (publica a cliente → N2) |
| ClickUp | Escritura activa (bandeja de salida) | — |
| Telegram, correo (Resend) | Escritura activa; correo a cliente siempre con aprobación | — |
| DataForSEO, Clarity, PageSpeed, Places, DigitalOcean | Solo lectura | — |
| Cloudflare, GitHub (módulo Web) | Escritura construida, apagada y simulada | Encender por partes |

**Ninguna de las 4 tareas del piloto (§8) necesita un permiso nuevo.**

---

## 7. La pantalla y el componente

**Bandeja** (evolución de «Para ti», misma ruta): 1. Crítico hoy (N2 y N1 urgentes) · 2. Un clic (N1) · 3. Hecho por la IA
(N0, plegado, con Deshacer) · 4. Historial. Filtros: departamento, cliente, persona. Tope de 20 por sección a la vista.

**Tarjeta** (componente común en `components/ui`): problema (1 línea), solución, impacto **antes** del botón, nivel y
confianza con icono y palabra, cliente/cuenta; botones `Aplicar (IA)` (solo si hay ejecutor y nivel ≤ N1), `Ya lo hice`,
`Descartar` (pide motivo); «Ver por qué» plegado con las 6 partes de tu propuesta. Se despliega sola si la confianza es
baja; preferencia «siempre desplegada» por usuario (modo formación); botón «explicación incorrecta o confusa».

**Explicación formativa — cómo se genera (directiva de optimización de IA):** plantilla por tipo de tarea (como
`finding-guide.ts` de Ads) rellenada **por código** con los datos del caso: coste 0 y siempre igual de fiable. IA (Haiku)
solo para «por qué esta solución» cuando la confianza no es alta o el usuario pulsa «explícame más». Estimado: >90 % de
tarjetas sin llamada de IA.

**Anti «aprobar sin mirar»:** en N2 no hay selección múltiple; el impacto va antes del botón; se guarda `shown_at` →
`decided_at` y si la mediana de una persona baja de ~3 s en 10 decisiones seguidas, aviso suave en la bandeja y en el
resumen semanal (no bloquea).

---

## 8. Piloto: las 4 primeras tareas

Criterios: la IA (o el código) acierta casi siempre, ya hay ejecutor o verificación, es reversible o interno, y no pide
permisos nuevos.

1. **Ads · negativa de término que come gasto (N1).** Ya tiene propuesta, historial de decisiones reinyectado, billete,
   Deshacer y resultado medible. Pasa a tarjeta con explicación formativa.
2. **Operaciones · nota → encargos de ClickUp (N1, candidata a N0).** Examen del prompt al 90-100 %, interno, se puede
   corregir. Es la mejor candidata para probar la promoción N1 → N0.
3. **SEO · hallazgo técnico con «Ya lo hice» + verificación automática (N1).** 4xx internos, redirecciones en cadena,
   canonical roto, página en el sitemap con noindex: la persona lo arregla, pulsa «Ya lo hice» y el siguiente rastreo
   confirma o reabre. Sin escribir en ninguna web.
4. **Ads · hallazgo → tarea de ClickUp (N1, candidata a N0).** Ya existe la regla por tipo; pasa al catálogo común.

Medir 3-4 semanas: % aplicadas, % descartadas por motivo, reversiones, tiempo hasta decidir, explicaciones marcadas
como confusas. Con eso se decide el siguiente departamento.

---

## 9. Fases

| Fase | Qué | Migración |
|---|---|---|
| F0 | Enric decide D1-D5 (abajo) | — |
| F1 | Sobre, catálogo de tipos, contrato de adaptador; adaptadores de las 4 fuentes del piloto; componente Tarjeta; Bandeja con las 4 secciones; pruebas (cada tipo con adaptador; N2 sin aprobación masiva; techo de nivel respetado) | Aditiva: 3 tablas |
| F2 | Registro común + Deshacer enlazado a `ads_write_log`; motivos de descarte → aprendizaje (`agt_corrections`) por cliente/departamento/tipo; tiempo hasta decidir y aviso | Aditiva |
| F3 | Promoción por tipo con la escalera de `trust.ts` generalizada (oferta y confirmación humana, bajada automática) | — |
| F4 | Resto de departamentos, uno a uno; ejecutores nuevos solo tras prueba real (WP en la web de Kijutech; reseñas de GBP) | Aditiva |

---

## 10. Decisiones que necesito de Enric

- **D1 · Ads y la IA.** Tu propuesta pone «negativas obvias» en N0. Choca con la regla vigente «solo humanos modifican
  Ads; la IA nunca» (§6.90, con barreras en las pruebas). **Recomiendo:** Ads con techo N1: «Aplicar (IA)» significa
  «la IA lo deja preparado y una persona confirma con un clic», como hoy. ¿Mantenemos la regla o la cambias?
- **D2 · Techo de N0.** **Recomiendo:** N0 solo para clases internas o de preparación (ClickUp, borradores, marcar); nada
  que envíe, gaste, publique o borre puede llegar a N0 aunque acumule aciertos.
- **D3 · La Bandeja sustituye a «Para ti»** (misma ruta, nuevo orden) en vez de una pantalla más. Recomiendo que sí.
- **D4 · Explicación por plantilla + IA solo si hace falta** (coste casi 0). Recomiendo que sí.
- **D5 · Piloto con las 4 tareas de §8** y sin encender ninguna escritura nueva. ¿Te valen o cambias alguna?

---

## 11. Auditoría independiente

(Se completa con el informe de Sonnet: fallos encontrados y qué se cambió.)

## 12. Sin verificar

- El estado real (encendido/apagado) de los interruptores `agencia_*` en producción: el inventario lee los valores por
  defecto del código.
- Que Business Profile permita responder reseñas con el permiso ya concedido.
- El volumen real de tarjetas por semana (para fijar el tope de la bandeja).
