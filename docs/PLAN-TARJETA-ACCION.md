# Plan: de INFORMAR a EJECUTAR CON PERMISO (Tarjeta de Acción)

**Fecha:** 13 dic 2026 · **Estado:** PROPUESTA (versión 2, tras la auditoría), sin código hasta que Enric la apruebe.
**Base:** inventario de lo construido (Fable 5.2, solo lectura) y la propuesta de Enric del 13 dic.
Plan escrito por Opus 5.5; auditoría independiente con Sonnet al final (§10).

---

## 0. En una frase

Más de la mitad del modelo ya existe: el contrato de adaptador (`ApprovalSource`), la política de aprobación con plazo, la
escalera de confianza, los verificadores y el aprendizaje por decisiones. El plan **no crea una tabla espejo**: la Tarjeta
es un `ApprovalItem` **enriquecido y derivado al leer** (explicación, confianza, impacto, deshacer, «ya lo hice»), con una
única tabla nueva de **eventos de solo añadir** (mostrada, decidida, motivo) y **una sola fuente de verdad del nivel** (la
que ya usa `trust.ts`). La bandeja es «Para ti» reordenada. Piloto con 4 tareas, sin permisos de escritura nuevos.

*(La versión 1 proponía una tabla `core_action_cards` espejo; la auditoría demostró que duplicaba `ApprovalSource` y se
desincronizaba. Ver §11.)*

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

| | A. Tabla única que sustituye a todas | B. Tabla espejo (sobre) + adaptadores *(versión 1)* | C. Solo agregación al leer, sin nada más | **D. Extender `ApprovalSource` + eventos de solo añadir (elegida)** |
|---|---|---|---|---|
| Qué es | Migrar las 10 tablas a una | `core_action_cards` con estado copiado de la fuente | «Para ti» tal cual, con otro orden | La tarjeta se deriva al leer de cada fuente; solo se guardan eventos |
| Coste | Muy alto; destructiva (línea roja) | Medio | Bajo | Medio-bajo |
| Riesgo | Rompe Ads, Web y el bot | **Desincronía**: `syncFindings`, el historial de Google en las negativas, Telegram y el planificador cambian la fuente sin pasar por el sobre → tarjetas huérfanas; segunda fuente de verdad del nivel | — | Hay que enriquecer adaptadores uno a uno |
| Lo que se pierde | Meses de lógica probada | Nada, pero se duplica `ApprovalSource`, `ops_agent_actions` y `trust.ts` | Tiempo hasta decidir, motivo común, explicación, confianza | Nada |
| Veredicto | Descartada | Descartada por la auditoría | Insuficiente | **Elegida** |

**Hipótesis (v2):** la tarjeta es una vista de cada fuente, no una copia; así no puede desincronizarse, y cada
departamento entra enriqueciendo su `ApprovalSource`. Cuestionada: (1) ¿objetivo final? Sí: niveles por tipo y promoción
son la supervisión graduable. (2) ¿coste a semanas vista? Las fuentes que aún no son `ApprovalSource` (negativas, pausas,
plan de Ads, Jefe SEO, estratega, web) hay que adaptarlas desde cero: F4 es más trabajo del que parecía en la v1.
(3) ¿algo sin usar? `emitDecision` ya alimenta el aprendizaje: basta pasarle el motivo tipado.

---

## 4. Modelo de datos propuesto (v2, todo aditivo)

**1. `ApprovalSource` ampliado** (`lib/core/capabilities.ts`, campos **opcionales**; las 4 fuentes actuales siguen igual
hasta que se enriquezcan): `explain(item)` → datos para la plantilla del tipo; `confidence` (alta / media / baja) y
`missingData`; `impact` (texto + `impactEur` opcional para ordenar); `taskType`; `markDoneByHuman?(item, user)`;
`undo?(item, user)`. Cada botón conserva su guard: `requirePermission` del nivel que corresponda y, en Ads, además estar
en `writerUserIds`.

**2. Una tabla nueva de solo añadir, `card_events`** (nombre a ajustar a la lista `CORE_TABLES` de las barreras, que se
amplía con su motivo): `tenant_id`, `source`, `item_id`, `event` (mostrada, abierta, aplicada, hecha_humano, descartada,
deshecha, explicacion_confusa), `actor`, `reason` (lista común) + `note`, `ms_to_decide`. Sin estado: la bandeja nunca la
usa para saber qué está abierto (eso lo dice la fuente), solo para métricas y aprendizaje. El «mostrada→decidida» se mide
en el navegador al abrir la tarjeta y se envía una vez, no una escritura por tarjeta pintada.

**3. Niveles: una sola fuente de verdad.** El nivel por tipo vive donde ya vive la autonomía (`ops_settings`, leído por
`trust.ts` y limitado por `clampAutonomy` y `CLASS_POLICY`). El núcleo expone un registro (`registerTaskType`) con el
techo de cada tipo; la pantalla de niveles lee y escribe ahí, no en una tabla nueva. Hay que generalizar la estadística de
`getTrustStats` (hoy solo cuenta `agent_tool`) para contar por tipo con los eventos de `card_events`.

**4. Deshacer:** lo hace cada fuente con su mecanismo (`ads_write_log` + `planUndo` en Ads, que **también** es Preparar →
Confirmar; copias del plugin en Web). No hay deshacer genérico de un clic para lo que escribe fuera.

**5. Motivos de descarte comunes** (ya hecho · no es un problema · no encaja con este cliente · el dato está mal ·
explicación confusa · ahora no · otro) → `card_events` y `emitDecision` (nota), que ya alimenta el aprendizaje. Ads no
reescribe prompts con ello (no escribe por IA): solo cuenta para la utilidad de los avisos (`usefulness.ts`).

**6. Si falla un N0:** la fuente lo marca con su verificador (`registerActionVerifier`); la tarjeta vuelve a la bandeja
como crítica, el tipo baja a N1 (`shouldDemoteTool` generalizado) y se avisa por `ops_notifications`.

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
| **SEO** | Hallazgo técnico por (proyecto × tipo), p. ej. «12 páginas en 4xx» → «Ya lo hice» + nuevo rastreo de esas URL | N1 | N1 | Hay que construir el estado «hecho por persona» y el re-rastreo de las URL afectadas |
| | On-page: título/meta vacíos o duplicados, alt de imágenes | N1 | N0 cuando haya ejecutor probado | No (conector WP apagado y sin probar en real) |
| | Propuesta del plan de mejora (`seo_plan_items`) → encargo | N1 | N1 | Sí (crea encargo) |
| | Plan de servicio y estrategia del trimestre (`seo_jefe_proposals`) | N2 | N2 | — |
| | Contenido que ve el cliente (artículos, páginas) | N2 | N2 | Borrador en WP |
| | Sitio caído, hackeo, SSL a punto de caducar, DNS | N3 | N3 | — |
| **Web / WordPress** | Parche en la web de cliente (`web_operations`) | N2 | N2 (aprobación obligatoria hoy) | Sí, apagado y simulado |
| | Web propia de la agencia | N1 | N1 | Sí, apagado |
| | Borrar, dominios, DNS | N3 | N3 | — |
| **Operaciones** | Nota → encargos de ClickUp (`note_conversion`) | N1 (revisión en pantalla) | N1 (hoy `allowed = ['aprobacion']`; subirlo es decisión aparte) | Sí (examen 90-100 %) |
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

## 8. Piloto: las 4 primeras tareas (v2, corregido por la auditoría)

1. **Ads · hallazgo → tarea de ClickUp (`ads.task`, N1).** Ya es `ApprovalSource`: valida el formato de tarjeta (explicación
   por plantilla de `finding-guide.ts`, confianza, impacto, motivo común) sin escribir fuera de la casa.
2. **SEO · propuesta del plan de mejora (`seo.plan`, N1).** Ya es `ApprovalSource`; al aplicar crea el encargo. Segundo
   departamento con el mismo formato.
3. **Ads · negativa de término (adaptador nuevo, N1, Preparar → Confirmar).** La de más valor para Eury; decisión por lote,
   escritura y deshacer con billete y solo para `writerUserIds`, como hoy. Necesita que Enric encienda la escritura.
4. **SEO · «Ya lo hice» en hallazgos técnicos por (proyecto × tipo) + re-rastreo de esas URL.** Hace falta un estado nuevo
   en `findings` (aditivo: ampliar el CHECK es cambiar una restricción → se pregunta, línea roja 1) y un re-rastreo corto;
   sin él, la confirmación llegaría con la auditoría mensual. Si no se aprueba el cambio de restricción, se sustituye por
   **Operaciones · nota → encargos** como tarjeta N1 (sin promoción a N0).

Se aplaza: la promoción N1 → N0 de `note_conversion` (hoy prohibida por diseño).

Medir 3-4 semanas: % aplicadas, descartes por motivo, reversiones, tiempo hasta decidir, explicaciones marcadas como
confusas.

## 9. Fases

| Fase | Qué | Migración |
|---|---|---|
| F0 | Enric decide D1-D5 (abajo) | — |
| F1 | `ApprovalSource` ampliado; plantillas de explicación; componente Tarjeta; «Para ti» por las 4 secciones (mismas consultas, con tope y caché por cuenta); `card_events`; adaptadores 1 y 2; pruebas (N2 sin aprobación masiva, techo de nivel respetado, cada guard) | Aditiva: 1 tabla |
| F2 | Adaptadores 3 y 4; motivos → `emitDecision`; tiempo hasta decidir y aviso | Aditiva (y la restricción de `findings` si se aprueba) |
| F3 | Estadística de confianza por tipo (no solo `agent_tool`) y promoción con la oferta y confirmación de `trust.ts`; registro `registerTaskType` en el núcleo | — |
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
- **D5 · Piloto con las 4 tareas de §8.** La 3 necesita encender la escritura de negativas (hoy apagada); la 4 necesita
  ampliar los estados de `findings` (cambio de restricción, por eso te lo pregunto). ¿Te valen o cambias alguna?

---

## 11. Auditoría independiente (Sonnet, contexto limpio)

Encontró 4 fallos graves en la versión 1; todos cambiados en esta versión:
1. La tabla espejo duplicaba `ApprovalSource`, la política de aprobación, los verificadores y `ops_agent_actions`, y creaba
   una segunda fuente de verdad del nivel → ahora se amplía `ApprovalSource` y el nivel sigue en `ops_settings` (§4).
2. La desincronía no se evitaba «en la misma transacción»: `syncFindings`, el cierre de negativas por historial de Google,
   Telegram y el planificador cambian la fuente sin pasar por el sobre → ahora la tarjeta se deriva al leer (§3).
3. «Nota → encargos candidata a N0» era falso (`allowed = ['aprobacion']`; la escalera no cuenta ese tipo) → aplazado (§8).
4. «Ya lo hice» en SEO no existía y la verificación tardaría hasta 30 días; 300 URL serían 300 tarjetas → unidad
   (proyecto × tipo), estado nuevo y re-rastreo corto (§8).
Medios recogidos: Ads es Preparar → Confirmar también al deshacer; guards por botón; las barreras de tablas exigen añadir la
tabla nueva a la lista con su motivo (se toca el núcleo: `capabilities.ts` y la lista de tablas); coste de «Para ti» en cada
carga de la barra lateral (tope y caché por cuenta); qué pasa si un N0 falla. Solo hay 4 fuentes registradas como
`ApprovalSource`, no 10: F4 cuesta más.

## 12. Sin verificar

- El estado real (encendido/apagado) de los interruptores `agencia_*` en producción: el inventario lee los valores por
  defecto del código.
- Que Business Profile permita responder reseñas con el permiso ya concedido.
- El volumen real de tarjetas por semana (para fijar el tope de la bandeja).
