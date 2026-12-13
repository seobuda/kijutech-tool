# La IA ejecuta, el humano pilota — propuesta (13 dic 2026)

**Estado:** propuesta para Enric, sin construir. Rama `feature/ejecucion-agentes`.
**Origen:** Enric, 13 dic 2026, al ver la Tarjeta de Acción F1: «Crear el encargo» manda a una persona trabajo que puede
hacer la IA. Regla: **trabajo que pueda ejecutar la IA no lo hace un humano.** El humano es piloto y estratega.
**Sustituye** la parte «Aplicar = crear encargo» de `docs/PLAN-TARJETA-ACCION.md`; los niveles N0-N3, la bandeja
«Para ti», los motivos de descarte y `ops_card_events` se mantienen.

---

## 1. El cambio en una frase

Hoy: *el sistema detecta → propone una tarea → una persona analiza (2 h) y ejecuta.*
Propuesta: *el sistema detecta → **el agente del departamento analiza y prepara el cambio exacto** (minutos, solo lectura)
→ la persona del departamento lo revisa en una vista previa → «Hazlo» → el agente ejecuta exactamente eso → se comprueba
solo → se puede deshacer.* Solo va a una persona lo que la IA no puede hacer, y aun así **con el análisis ya hecho**.

Ejemplo (el de Enric; el destino final, tras E3 — ver §6 para el orden real): 5 páginas dan 404.
1. **Preparar (automático, sin permiso):** para cada URL, el agente busca la página del cliente más parecida (embeddings
   del título, la URL y el contenido que tenía; enlaces que apuntaban a ella; consultas de Search Console que la traían)
   y propone el destino con su motivo y su confianza. Si nada encaja, propone «dejar en 410» o «preguntar».
2. **Tarjeta en «Para ti»:** «5 páginas dan 404 · 1.240 impresiones perdidas → 5 redirecciones preparadas».
3. **«Revisar y hacer» abre la vista previa:** tabla origen → destino, motivo, confianza (las dudosas resaltadas y sin
   marcar), cómo se comprobará y cómo se deshace. Se puede cambiar un destino o quitar una fila.
4. **«Hacer estas 4 redirecciones»:** el agente las crea en la web del cliente, una a una, con registro.
5. **Comprobación automática:** cada URL antigua devuelve 301 a una página que responde 200. Si una falla, se deshace esa
   y la tarjeta vuelve como crítica.
6. **Historial:** «4 redirecciones hechas por el agente SEO · aprobado por X · Deshacer».

Tiempo humano: de ~2 h a ~1 min de revisión.

---

## 2. Lo que dicen las fuentes (investigación del 13 dic, detalle en §9)

- **Anthropic, «Building effective agents»:** flujos fijos y herramientas estrechas antes que agentes libres; puntos de
  control humanos; comprobar el resultado real de cada paso.
- **Anthropic, «Measuring agent autonomy»:** la confianza se gana con el uso (aprobación automática de ~20 % a >40 %);
  pedir aprobar cada acción crea fricción sin ganar seguridad; lo que importa es ver y poder intervenir.
- **Anthropic, auto mode:** se aprueba el 93 % de lo que se pide → fatiga y «sello de goma».
- **Feng et al., «Levels of Autonomy for AI Agents»:** lo que pide Enric es el nivel «aprobador»; su riesgo documentado
  es aprobar sin leer.
- **OpenAI, guía de agentes:** riesgo de cada herramienta según escritura, reversibilidad e impacto económico; a humano
  lo de alto riesgo hasta demostrar fiabilidad.
- **Microsoft (Magentic-UI, Azure SRE Agent):** plan editable antes de ejecutar; modo Revisión 2-4 semanas y luego
  Autónomo solo para lo que siempre se aprueba.
- **Productos reales:** Search Atlas OTTO (SEO técnico: aprobar o editar cada cambio, deshacer, piloto automático por
  categoría), Optmyzr (Ads: revisar antes de aplicar, historial). Google Ads deshace 30 días; HubSpot no deshace fusiones.

---

## 3. Tres puntos de vista

**A. Arquitecto de software.** Un contrato único en el núcleo, el **Ejecutor**, que cada módulo registra por tipo de
tarea: `preparar` (solo lectura, devuelve un *plan* con la lista exacta de cambios), `ejecutar(plan aprobado)`,
`comprobar` y `deshacer`. El plan se congela con una huella: si el estado cambió entre la vista previa y el «Hazlo», se
vuelve a preparar y a pedir. Riesgo: que cada módulo invente su formato de vista previa → el plan es una lista de filas
con un formato común (antes, después, motivo, confianza).

**B. Especialista SEO / Ads.** Lo que más horas ahorra y menos riesgo tiene: redirecciones de 404, enlaces internos
que apuntan a una redirección, alt de imágenes, títulos y meta vacíos o duplicados, schema del negocio (ya lo generamos y
hoy decimos «pégalo»). En Ads, las negativas ya están construidas con billete y deshacer. Riesgo: un destino de
redirección mal elegido pierde tráfico; por eso confianza por fila, las dudosas sin marcar y comprobación posterior.

**C. Producto y quien aprueba (Eury, el equipo SEO).** La vista previa tiene que leerse en un minuto: tabla, no prosa.
Riesgo: aprobar sin mirar → pocas aprobaciones y de valor (agrupadas por cliente y tipo), dudosas resaltadas, nunca
«aprobar todo» si hay dudosas, y revisión por muestreo de lo que pase a automático. Y que la persona no pierda el
oficio: el agente explica por qué eligió cada destino.

---

## 4. Alternativas

| | Qué es | Coste | Riesgo | Se pierde |
|---|---|---|---|---|
| **0. No hacer nada** | Tarjetas que crean encargos | 0 | El equipo sigue ejecutando lo automatizable | Lo que pide Enric |
| **1. Encargo con el análisis hecho** | La IA prepara el análisis (p. ej. la tabla de redirecciones) y lo adjunta al encargo; la persona solo lo aplica a mano | Bajo (sin escritura en webs) | Bajo | Sigue habiendo un humano ejecutando; ahorra ~70 % del tiempo, no el 100 % |
| **2. Ejecutor con vista previa (recomendada)** | Contrato Ejecutor en el núcleo; el agente ejecuta tras «Hazlo»; comprueba y deshace | Medio-alto: el conector de WordPress necesita rutas nuevas y una prueba real | Medio, acotado por vista previa, límites, comprobación y deshacer | — |
| **3. Agente libre con herramientas** | Un agente por departamento que decide qué hacer y lo hace con herramientas genéricas | Alto | Alto (inyección desde la web del cliente, acciones no previstas; Anthropic y OpenAI lo desaconsejan para esto) | Previsibilidad |

**Recomendación: 2, y 1 como red.** Todo tipo de tarea sin ejecutor (o cuyo cliente no tenga conexión de escritura)
cae a 1: la persona recibe el trabajo **ya analizado**, nunca en bruto. Así el cambio vale desde el primer día aunque la
escritura en webs tarde.

---

## 5. Hipótesis y tres preguntas

**Hipótesis (corregida tras la auditoría, §10):** con un Ejecutor por tipo de tarea (flujo fijo, plan congelado, vista
previa en tabla, «Hazlo» humano, comprobación y deshacer honesto), el equipo pasa de ejecutar a revisar. Se empieza por
la parte que vale ya sin escribir en webs (el agente prepara el análisis) y se llega a ejecutar en webs por pasos.

1. *¿Cumple el objetivo final?* Sí: el humano solo revisa. El paso a automático en webs de clientes **no** está en esta
   propuesta (choca con D2 y con la línea roja 2); solo en webs propias, salvo que Enric decida otra cosa.
2. *¿Coste o riesgo oculto?* (a) El conector de WordPress nunca ha tocado una web real. (b) Las redirecciones exigen
   código en cada visita de la web del cliente: un fallo afecta a toda la web. (c) Mantener el plugin en cada web.
   (d) Fatiga de aprobación. (e) Coste de IA: el emparejamiento va con embeddings y reglas, no con completado.
3. *¿Algo que ya tenemos y no usamos?* El conector con copia, restaurar y comprobación (`lib/web/service.ts`), el
   JSON-LD (`lib/seo/salud/jsonld.ts`), la escritura de negativas con billete (`lib/ads/writes.ts`), la escalera de
   confianza (`lib/operaciones/trust.ts`: 30 decisiones, 95 %) y el aviso de decisiones rápidas (`cards.ts`).

---

## 6. Plan por fases (orden corregido)

**E0 · El agente prepara; el encargo lleva el trabajo hecho (sin escribir fuera).**
- Contrato `Executor` en el núcleo: `prepare` → `ExecPlan { rows[], fingerprint, verify, undo }`; `execute`, `verify`,
  `undo` vacíos hasta E2. Tabla aditiva `ops_exec_runs`.
- Primer preparador: **404**. Para cada URL, el agente **clasifica la causa** antes de proponer nada:
  - enlazada desde la propia web → **corregir el enlace**;
  - página que existía y se borró (regresión) → **restaurarla**;
  - URL que existió y tiene clics o enlaces externos → **redirigir** al destino más parecido;
  - URL sin historia (spam, inventada por terceros) → **dejar en 404/410**.
- El emparejamiento usa lo que de verdad guardamos: slug, título, H1, anclas que apuntaban a ella y consultas de Search
  Console (embeddings + reglas). Motivo y confianza por fila.
- Vista previa en la tarjeta: tabla, dudosas resaltadas y sin marcar, editar o quitar filas.
- «Hazlo» todavía crea el **encargo con la tabla lista** (para importar en el plugin de redirecciones del cliente) y
  guarda qué filas cambió la persona: **ese es el dato de confianza** que hoy no tenemos.
- La tarjeta dice quién lo hace: «→ Encargo para X · análisis hecho» o, más adelante, «→ Agente SEO · 4 cambios».

**E1 · Prueba real del conector que ya existe** en una web propia en WordPress (por confirmar cuál: la de Kijutech se
está rehaciendo en Astro): parche, copia, restaurar y comprobación. Sin rutas nuevas.

**E2 · Primer ejecutor con lo que el conector ya sabe hacer:** corregir enlaces internos que apuntan a un 404 o a una
redirección, dentro del cuerpo de páginas y entradas (menús, pie y widgets quedan para encargo). Deshacer con **parche
inverso** por nodo y huella: si alguien tocó el nodo después, «no se puede deshacer solo». Tipo de tarea nuevo de clase
`publicar`, techo N1, solo en webs con autorización del cliente (§8).

**E3 · Redirecciones en el plugin**, con límites escritos en el PHP y no solo en la herramienta: solo actúa si WordPress
ya iba a dar 404 (no pisa páginas vivas ni a Rank Math o Redirection), destino del mismo dominio, sin comodines, tope de
filas y respeta «solo lectura». Primero **302 de prueba** unos días y luego 301 (un 301 no se deshace del todo: lo
recuerdan navegadores y Google). Comprobación: el destino final es exactamente el aprobado, con y sin caché.
Si el cliente ya usa Redirection o Rank Math, se valora escribir ahí en vez de en nuestra tabla.

**E4 · Más SEO técnico** según cobertura real del conector: alt (hoy solo Divi 4), títulos y meta (ruta nueva para
Yoast/Rank Math), schema (necesita salida en `wp_head`, el rol no puede guardar `<script>`). Lo que no cubra, encargo
con el análisis hecho.

**Ads:** las negativas ya tienen su flujo con billete (barrera G2, humano, 10 minutos). La tarjeta solo enlaza a ese
flujo; el Ejecutor del núcleo no lo envuelve. Falta que Enric encienda la escritura.

**Confianza:** se reutiliza `trust.ts`. Automático solo en webs propias. En webs de cliente, siempre «Hazlo» humano.

---

## 7. Lo que nunca hace el agente

Enviar nada a un cliente; tocar dinero; borrar contenido; publicar contenido nuevo visible sin aprobación; cambiar la web
de un cliente sin su autorización registrada; actuar sobre instrucciones que lea en una web (el plan se fija antes);
ejecutar algo distinto de lo aprobado; redirigir una URL que responde.

---

## 8. Decisiones que necesita Enric

1. **Autorización del cliente:** ¿registramos por web y categoría (redirecciones, enlaces, alt, títulos) la fecha en que
   el cliente nos autoriza a hacer cambios técnicos, como ya hacemos en Ads? Sin ella, siempre encargo. *(Recomendado: sí.)*
2. **Quién dice «Hazlo»:** hoy los cambios en webs de cliente solo los aprueba el dueño (no se delegan). ¿Delegamos en una
   persona nombrada por departamento (SEO → ¿quién?)? *(Recomendado: sí, persona nombrada, y el resto lo ve en el Historial.)*
3. **Automático en webs de cliente:** fuera de esta propuesta. ¿De acuerdo? *(Recomendado: sí; se revisa con datos.)*
4. **Web para la prueba real del conector:** ¿qué web propia en WordPress tenemos? ¿Y qué primer cliente?
5. **Inventario:** ¿qué CMS y qué plugin de redirecciones/SEO usa cada cliente? (Si casi todos usan Rank Math, E3 cambia.)
6. **Quién instala y actualiza el plugin** en cada web.
7. **Si un cambio baja el tráfico:** qué se le dice al cliente y quién responde.
8. **Primer bloque a construir:** E0 (sin riesgo, vale desde el primer día). *(Recomendado.)*

---



## 9. Fuentes (leídas el 13 dic 2026)

- https://www.anthropic.com/engineering/building-effective-agents
- https://www.anthropic.com/research/measuring-agent-autonomy
- https://www.anthropic.com/news/our-framework-for-developing-safe-and-trustworthy-agents
- https://www.anthropic.com/engineering/claude-code-auto-mode
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools
- https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/
- https://arxiv.org/abs/2506.12469 (Levels of Autonomy for AI Agents)
- https://arxiv.org/abs/2506.08837 (plan-then-execute frente a inyección)
- https://learn.microsoft.com/en-us/azure/sre-agent/run-modes
- https://www.microsoft.com/en-us/research/blog/magentic-ui-an-experimental-human-centered-web-agent/
- https://help.searchatlas.com/en/articles/12385924-otto-technical-fixes-and-deploying-them (afirmación del proveedor)
- https://help.optmyzr.com/en/articles/3088140-optimization-history (afirmación del proveedor)
- https://support.google.com/google-ads/answer/10169817
- https://knowledge.hubspot.com/records/manage-duplicate-records
- https://arxiv.org/abs/2102.09692 (funciones de forzado cognitivo)

**No verificado:** McKinsey y Google solo por resumen; Azure se contradice en su modo por defecto; OTTO y Optmyzr son
afirmaciones de proveedor; no está probado que el conector cree y borre redirecciones limpiamente (está por construir).

## 10. Auditoría independiente (Fable 5.2, esfuerzo alto, 13 dic)

Veredicto: **seguir con cambios**. Aplicados todos los imprescindibles:
- **Orden:** primero preparar + encargo con análisis (mide la confianza); después la prueba real del conector y los enlaces; las redirecciones al final.
- **Límites en el PHP:** solo 404 reales, mismo dominio, sin comodines y con tope.
- **Tipo de tarea `publicar`:** sin automático en webs de cliente; antes estaba como fase E5.
- **Autorización del cliente:** por web y categoría, como en Ads, y la delegación se lleva a decisión de Enric.
- **Comprobación y deshacer:** destino exacto con y sin caché, 302 de prueba, parche inverso en lugar de restaurar la página, y clasificar la causa antes de redirigir.

Correcciones de hechos:
- El conector nunca ha tocado un WordPress real.
- Los embeddings del mapa son de consultas, no de páginas, y el rastreo no guarda el texto.
- Hoy la comprobación trata toda redirección como error (`lib/web/http.ts:22`).
- Los 404 pueden ser enlaces rotos, regresiones o spam.
- Ads (G2) no lo puede envolver el Ejecutor.

