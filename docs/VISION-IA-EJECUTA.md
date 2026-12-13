# La IA ejecuta, el humano pilota — rediseño de toda la herramienta (13 dic 2026)

**Estado:** propuesta para Enric, sin construir. Rama `feature/ejecucion-agentes`. Auditada por Fable (§8).
**Regla de Enric (13 dic 2026):** *trabajo que pueda ejecutar la IA no lo hace un humano.* El humano es piloto y
estratega: decide, revisa y dice «Hazlo». No ejecuta.
**Relación con otros documentos:** `docs/PLAN-EJECUCION-AGENTES.md` es el anexo de un caso (404 y redirecciones,
auditado, con las fuentes externas en su §9). `docs/PLAN-TARJETA-ACCION.md` (N0-N3, «Para ti») se mantiene; el botón
principal de cada tarjeta deja de ser «Crear encargo».

---

## 1. Qué hemos visto (con sus límites)

**ClickUp, tareas cerradas del 13 sep al 13 dic de 2026: 197.** Cuentan tareas, no horas, y hay ruido:
26 «Optimizar la web y mejorar el rendimiento» se cerraron el mismo día (una pasada de una jornada, no 27 trabajos);
16 tareas de Ads se cerraron en dos instantes del 5 oct (limpieza de pendientes antiguos); las 16 de altas de Club
Pilates, en bloque y sin responsable; 3 son pruebas. Nadie registra tiempo (1 entrada en tres meses).

Aun así el patrón es claro: **lo más repetido es ejecutar cambios en webs de clientes** (textos marcados en landings
×12, cambios de copy, imágenes, enlaces, botones, autor, avisos), luego **Ads** (recursos, anuncios, términos,
conversiones), **informes**, **contenido** y **altas repetitivas**. Y el trabajo nace de dos sitios: lo que **detecta**
el sistema y lo que **pide** el cliente o Enric (correos, vídeos, documentos, textos marcados).

**Inventario del código (72 trabajos que hoy acaban en una persona):** 19 la IA ya podría hacerlos · 16 necesitan una
conexión de escritura · 23 la IA los prepara y la persona aplica · 14 son de persona (dinero, cliente, estrategia).
Todas las vías acaban en `workSource().createTask` → encargo en ClickUp.

**Lo que puede escribir hoy el conector de WordPress** (nunca probado en una web real): textos, enlaces y URL de imagen
dentro del cuerpo de páginas y entradas, con copia y restaurar. **No** puede: publicar contenido nuevo, subir imágenes,
menús, ajustes, plugins, caché, Yoast/Rank Math, código ni formularios. Cubre aproximadamente **un tercio** del trabajo
web real. Llegar a «casi todo» exige darle más poder (§6, decisión 2).

**Primera tarea al empezar:** medir horas de verdad con lo que ya existe (`ops_task_times` y la jornada, hoy apagada),
para saber el ahorro real. Ejemplo que invita a la prudencia: seis landings de Club Pilates se cerraron en 62 minutos;
el ahorro por tarea puede ser de minutos, no de horas, en algunos tipos.

---

## 2. El modelo

### 2.1 Cada trabajo, la misma pregunta

| Quién | Cuándo | Qué ve la persona |
|---|---|---|
| **El agente ejecuta** | Hay herramienta de escritura, el cambio se comprueba y se deshace | Vista previa exacta → «Hazlo» → hecho, comprobado, con deshacer |
| **El agente prepara** | Falta la conexión o no se puede escribir (hosting, caché) | Trabajo ya analizado, listo para aplicar en minutos |
| **Persona** | Dinero, relación con el cliente, estrategia, criterio | La decisión, con el análisis del agente al lado |

No es una clasificación nueva: sale de lo que ya existe (nivel N0-N3 del tipo, clase de acción y «¿tiene ejecutor?»).
Cada conexión de escritura nueva mueve trabajos de «prepara» a «ejecuta». El encargo humano es el último recurso y
siempre llega con el trabajo previo hecho.

### 2.2 Sin motor nuevo: se amplía lo que hay

Ya existen cinco mecanismos (ejecutores de cambio de los agentes, fuentes de aprobación con tarjeta, pasos de
objetivo, la barrera G2 de Ads y las operaciones web con copia). **No se crea un sexto.** Se amplía el ejecutor de
cambios (`ChangeExecutor`) con vista previa en filas, huella y deshacer, y la tarjeta muestra esas filas. G2 de Ads y
las copias del conector no se tocan: la tarjeta enlaza a ellos.

### 2.3 Defensas contra aprobar sin leer

Vista previa en tabla; filas dudosas resaltadas y sin marcar; nunca «aprobar todo» con dudas; aviso de decisiones
rápidas (ya existe); en webs de clientes, captura antes/después (la comprobación actual solo mira el texto); revisión
por muestreo. No se mide «minutos de revisión» como objetivo (premiaría aprobar deprisa), sino **filas corregidas** y
**fallos de comprobación**.

### 2.4 «Para ti» es la cabina

Solo decisiones: «Hazlo» de lo preparado, decisiones de persona y excepciones. Lo que hacen los agentes va a un
registro con deshacer.

---

## 3. Barreras que no cambian (salvo que Enric decida otra cosa, §6)

- Dinero (pujas, presupuestos): persona. Mensajes a clientes: siempre aprobados por una persona.
- Webs de clientes: siempre «Hazlo» humano, con autorización del cliente registrada por web y tipo de cambio.
- Google Ads: hoy solo negativas y pausar/reanudar, con G2 y una persona.
- El agente no actúa por instrucciones que lea en una web o un correo: el plan lo fija el sistema y lo aprueba una persona.
- Toda ejecución deja copia o inverso, comprobación y registro de quién aprobó. Interruptor general por fase.

---

## 4. Hoja de ruta: vertical primero, generalizar después

| Fase | Qué | Criterio para pasar a la siguiente |
|---|---|---|
| **V0 · Primer caso de punta a punta** | (a) Prueba real del conector en una web propia (parche, copia, restaurar). (b) «Cambios de texto en una landing»: el agente prepara los cambios (de lo que detecta el sistema o de una lista de textos dada), vista previa antes → después, «Hazlo», comprobación y deshacer. Sin PHP nuevo. (c) Medición de horas encendida | 20 ejecuciones sin rotura y < 10 % de filas corregidas |
| **V1 · Generalizar el contrato** | Ampliar `ChangeExecutor` (vista previa, huella, deshacer) con lo aprendido; los trabajos «preparables» llegan preparados, a demanda (cuando alguien abre la tarjeta), con reglas antes que IA | Que la tarjeta de cada tipo diga quién lo hace |
| **V2 · Más webs** | Según la decisión 2: meta, alt, schema, enlaces, redirecciones (anexo); inventario de CMS de clientes; instalación y actualización del plugin | Por tipo, igual que V0 |
| **V3 · Paid Media** | Lo que ya se puede (negativas, pausas) desde la tarjeta; informes mensuales con aprobación de envío; ampliar escrituras solo si Enric lo decide (decisión 5) | — |
| **V4 · Contenido y local** | Artículo hasta «Publicar» con «Hazlo»; Business Profile (el permiso ya está concedido) | — |
| **V5 · Peticiones del cliente** | Correo, vídeo o documento → pares «antes → después» con la cita literal y el remitente contrastado con la ficha; sin HTML, scripts ni enlaces externos | — |
| **V6 · Altas repetitivas** | Checklists (Club Pilates) como playbooks; GoHighLevel con escritura es integración nueva | — |

---

## 5. Lo que se le pide al equipo

El trabajo de Jesús, Eury y Mayelin cambia de ejecutar a revisar y decidir. Hay que explicarlo antes de V0 (quién
aprueba qué, qué se mide y para qué), con el mismo cuidado que el resto de sistemas que miden al equipo.

---

## 6. Decisiones de Enric

1. **¿Aprobado el modelo (§2) como dirección de toda la herramienta?**
2. **Poder en WordPress.** El conector se diseñó limitado a propósito (rol restringido: solo textos, enlaces e
   imágenes del cuerpo). Para que el agente haga la mayoría del trabajo web hay que darle más: meta SEO, subir
   imágenes, menús, ajustes de plugins. Más poder = más riesgo, y las claves de ~30 webs vivirían en nuestra base.
   ¿Ampliamos por pasos (recomendado: un permiso nuevo cada vez, con su prueba) o lo mantenemos limitado?
3. **Quién dice «Hazlo».** Hoy en webs de cliente solo decides tú, y la escalera de confianza solo cuenta tus
   decisiones. Delegar en Jesús / Eury / Mayelin es un **cambio de seguridad** (permiso nuevo «aprobador de
   departamento», con su auditoría). ¿Lo planteamos, o lo mantienes tú al principio?
4. **Autorización de los clientes** para cambios técnicos en su web, registrada por web y tipo (como en Ads). ¿Sí?
5. **Google Ads.** Hoy solo negativas y pausas. Recursos, anuncios y conversiones serían escrituras nuevas (las
   conversiones afectan a la puja automática). ¿Se exploran o se quedan en «el agente prepara»?
6. **Automático.** Hoy publicar nunca es automático (decisión D2). ¿Sigue así incluso en webs propias?
7. **Si un cambio rompe una web o baja el tráfico:** quién responde y qué se le dice al cliente.
8. **El plugin:** quién lo instala y lo actualiza en cada web, y con qué web propia lo estrenamos.
9. **Medir horas** con la jornada y los tiempos que ya existen (apagados). ¿Los encendemos?
10. **Criterio de parada** por fase: propuesto en §4 (20 ejecuciones sin rotura, < 10 % de filas corregidas).

---

## 7. Fuentes

Ver `docs/PLAN-EJECUCION-AGENTES.md` §9 (Anthropic «Building effective agents», «Measuring agent autonomy», auto mode y
marco de agentes seguros; OpenAI, guía de agentes; Feng et al., niveles de autonomía; Azure SRE Agent; Search Atlas
OTTO; Optmyzr; Google Ads; HubSpot; Buçinca et al.).

## 8. Auditoría independiente (Fable 5.2, esfuerzo alto, 13 dic)

Veredicto: **seguir con cambios.** Aplicados:
- Datos de ClickUp leídos con sus sesgos: cierres en bloque, pruebas, conteo frente a horas.
- Cobertura real del conector: un tercio, y la ampliación pasa a ser una decisión.
- Sin motor nuevo: se amplía `ChangeExecutor`.
- V0 vertical y pequeño: cambios de texto.
- Delegar el «Hazlo» pasa a tratarse como cambio de seguridad.
- Peticiones en lenguaje libre fuera de los primeros pasos y con defensas.
- Ampliar las escrituras de Ads como decisión explícita.
- Automático frente a D2.
- Defensas contra el sello de goma y captura antes/después.
- Decisiones de responsabilidad, plugin, parada y medición.
