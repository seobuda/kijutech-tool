# Director de cuenta (M3 del modelo operativo): diseño (14 dic 2026)

Fuente: `docs/MODELO-OPERATIVO-IA.md` §2.2, §4.3, §10 y fila M3 del §13. El inventario del código lo hizo un subagente (Sonnet), que solo leyó el código. Este documento sigue el protocolo de decisión de `CLAUDE.md`.

## Problema

Hoy no hay ninguna pieza que diga, por cliente: «este trimestre buscamos esto, con estas horas y este presupuesto, y no hacemos esto otro». Las piezas que existen trabajan por separado:
- El **estratega** (`lib/estrategia/strategist.ts`, Opus, semanal) propone tareas sueltas. Está activo en 1 solo cliente (M0), que no tiene objetivos.
- El **Jefe SEO** hace el plan maestro de 12-24 meses. No recibe objetivos ni límites de fuera: solo las horas del proyecto y la memoria del cliente.
- El **plan de Ads** son reglas, con límites sacados de `ads_goals`. El estratega no ve Ads.
- Los **objetivos** están dispersos en tres sitios: `est_objectives`, `ads_goals` y `clients.goals`.

El M3 pide un Director en los 2 clientes piloto, CentrosDym y rfserveis, que haga cuatro cosas:
1. Diagnóstico.
2. Estrategia trimestral, revisada por el juez.
3. Límites al Jefe SEO y al plan de Ads.
4. Un interruptor que apague el estratega allí.

Criterio de salida: Enric aprueba con como mucho una vuelta de cambios, y el coste es de 1,5 $ o menos por cliente y mes.

## Tres puntos de vista

1. **Arquitecto de software.** Estrategia es un módulo y no puede importar `seo` ni `ads`, y ninguno de los dos puede importar `estrategia`. Los límites tienen que viajar por el núcleo, con una capacidad nueva: un proveedor de «directrices del cliente» que registra Estrategia y que leen el Jefe SEO y el plan de Ads. Para leer Ads, el Director necesita a su vez que Ads registre su sección del expediente (`registerProjectDossierProvider`). Riesgo: crear un segundo «cerebro» que duplique el estratega.
2. **Director de agencia (dominio).** La estrategia trimestral solo sirve si cabe en una página y se puede defender ante el cliente. Tiene que llevar:
   - objetivo de negocio con meta, horas por servicio y presupuesto de Ads;
   - lo que el cliente no quiere;
   - una tesis («ganar la zona norte con la ficha y dos landings»), hipótesis, riesgos y la alternativa descartada.

   Riesgo: que el texto sea genérico. Por eso el juez revisa la estrategia siempre, y el código comprueba que cada cifra salga del expediente.
3. **Costes, seguridad y producto.** Un Opus trimestral por cliente cuesta unos 0,6-1 $; con un juez de ~0,05 $, sale a menos de 0,5 $ al mes por cliente. Va por debajo del tope `est_%` (30 $) y del global (150 $).
   - La estrategia **nunca ejecuta nada**: la aprueba Enric (decisión 14 del §14) y, mientras no decida, sigue vigente la anterior.
   - Lo que llega al Jefe y a Ads son **límites** (horas, presupuesto máximo, exclusiones) y **objetivos**, no órdenes.
   - Los límites de presupuesto de Ads no se escriben en Google Ads: solo informan al plan.

## Alternativas

| | Qué es | Coste | Riesgo | Esfuerzo | Qué se pierde |
|---|---|---|---|---|---|
| **A. No hacer nada** | Seguir con el estratega semanal y el Jefe | 0 | No hay una dirección por cliente; el modelo operativo se queda a medias | 0 | El M3 entero |
| **B. Módulo nuevo `director` (`dir_*`)** | Tablas, cola y pantalla propias | Medio | Duplica la cola, los ajustes y el tope de Estrategia; otro módulo más que mantener | Alto | Nada, pero repite trabajo |
| **C. El Director como evolución de Estrategia** (elegida) | Una tabla `est_directions` con la estrategia trimestral versionada y el mismo patrón de cola, tope y expediente del estratega, más una capacidad del núcleo de directrices | Bajo | El estratega y el Director conviven en el mismo módulo; el interruptor tiene que dejarlo claro | Medio | — |
| D. Ampliar el prompt del estratega | Que el estratega semanal también escriba la estrategia | Bajo | Una estrategia cada semana (caro e inestable); mezcla tareas con dirección | Bajo | La cadencia trimestral y la aprobación por versiones |

## Hipótesis

El Director se construye dentro de Estrategia:
- Una estrategia trimestral versionada por cliente, generada por Opus a petición, cada trimestre o por un disparador. Pasa por el juez de calidad y por comprobaciones de código, y la aprueba Enric con una tarjeta de su familia, que solo decide el dueño.
- Una vez aprobada, publica en el núcleo las **directrices** del cliente: objetivos, horas por servicio, presupuesto de Ads entre un mínimo y un máximo, y exclusiones.
- El Jefe SEO y el plan de Ads las leen como entrada. Al activar el Director en un cliente se apaga allí el estratega semanal.

**Primer cuestionamiento: ¿cumple el objetivo final?** Sí. El objetivo es que la IA dirija con supervisión, y esto da una dirección por cliente que alimenta a los ejecutores y que un humano aprueba.

**Segundo cuestionamiento: ¿qué coste o riesgo oculto tiene a semanas vista?**
1. Que el Jefe SEO ignore las directrices. Hay que meterlas en su prompt y en `validatePlan`, como aviso si el plan pide más horas de las que da la directriz.
2. Que la estrategia caduque y nadie la renueve. Se propone sola 21 días antes de que acabe el trimestre (el mismo patrón que los ciclos del Jefe) y avisa a Enric.
3. Un cambio de prompt sin examen. El prompt nuevo nace sin examen; se marca como pendiente y el juez hace de control mientras tanto.

**Tercer cuestionamiento: ¿hay algo que ya tenemos y no usamos?** Sí, y se reutiliza todo:
- `buildDossier` del estratega, como expediente;
- `est_objectives` y `proposeTargets`, para los objetivos;
- `client_memory` de tipo «restriccion», para lo que el cliente no quiere;
- `ads_goals`, para el presupuesto;
- el juez (`registerDeliverableType`);
- las tarjetas (`registerApprovalSource`);
- el tope `est_%`.

No hace falta crear nada de eso de nuevo.

## Qué se construye (tanda 1 del M3)

1. **Migración aditiva `0114_est_director.sql`**:
   - tabla `est_directions`: `tenant_id`, `client_id`, `quarter` (por ejemplo `2027-Q1`), `version`, `status` (preparando, propuesta, aprobada, sustituida, rechazada o fallida), `content` jsonb, `checks` jsonb (comprobaciones de código), `review_id` (juez), `cost_usd`, `error`, `reason`, `decided_by`, `decided_at` y `created_at`. Un índice único asegura una sola aprobada por cliente y trimestre;
   - prompt `est_director` sembrado con `ON CONFLICT DO NOTHING`.
2. **Contenido** (JSON validado por código):
   - `resumen`, `diagnostico[]` y `tesis`;
   - `objetivos[]` con `{titulo, kpi?, meta, fecha, evidencia}`;
   - `lineas[]` con `{servicio: seo|ads|web|contenido, objetivo, horasMes, acciones[]}`;
   - `limites`, con `{horasMesTotal, adsPresupuestoMin?, adsPresupuestoMax?, noHacer[]}`;
   - `hipotesis[]`, `riesgos[]` y `alternativaDescartada {que, porque}`.
3. **Comprobaciones de código** (en `lib/estrategia/director-rules.ts`, sin IA):
   - la suma de horas por línea no puede superar las horas contratadas;
   - el presupuesto de Ads tiene que caber entre `ads_goals.budgetMin` y `budgetMax` si existen;
   - cada objetivo cita evidencia que esté en el expediente;
   - la lista `noHacer` incluye las restricciones aceptadas de la memoria del cliente;
   - tiene que haber al menos una hipótesis y una alternativa descartada.
4. **Juez:** se registra el tipo de entregable `est_direccion`, con criterios de concreción, coherencia con los datos, factibilidad y foco.
5. **Tarjeta para Enric:** fuente `est.direccion`, familia `operaciones`, `decider: 'owner'`, riesgo alto, solo desde el panel.
   - Aprobar deja la estrategia como aprobada y la anterior como sustituida, y publica las directrices.
   - Rechazar exige un motivo, que entra en la versión siguiente.
6. **Capacidad del núcleo** `clientDirectives(tenantId, clientId)`: la registra Estrategia y devuelve `{quarter, objetivos, lineas, limites}` de la estrategia aprobada vigente, o null.
   - El Jefe SEO la mete en `{anterior}` como bloque «Directrices del Director», y `validatePlan` avisa si se pasa de horas.
   - El plan de Ads la añade a su entrada como `directives`; una regla avisa si el presupuesto usual sale del rango.
   - **Ninguna escritura en Google Ads.**
7. **Interruptor por cliente:** proceso `director` en el catálogo del plan (fase 2), apagado por defecto. Al encenderlo en un cliente, el estratega semanal se omite en ese cliente; lo comprueba `runEstratega`.
8. **Pantalla:** sección «Director» en la pestaña Estrategia de la ficha del cliente, con la estrategia vigente, la propuesta y el botón «Preparar estrategia» (admin).
9. **Mapa Visual, `ESTADO.md` y pruebas.**

**Fuera de esta tanda:**
- informe mensual consolidado;
- revisión trimestral con cierre;
- las cohortes;
- la estrategia de Ads propuesta por IA (M5).

## Sin verificar

- El coste real de Opus con este expediente: la estimación es de 0,6-1 $ por estrategia, sin medir.
- Cuántas horas contratadas tienen CentrosDym y rfserveis en producción.
- Si el Jefe SEO respetará las directrices metidas en el prompt: hay que medirlo con el primer plan.

## Auditoría independiente (Fable 5.2, esfuerzo alto, 14 dic): «seguir con cambios»

La alternativa C se mantiene. Los cambios que entran en el diseño son los siguientes.

**Graves**
- **G1. Los clientes piloto no tienen plan de seguimiento.** Sin plan, no hay ni expediente ni interruptor.
  - Paso 0, para Enric: dar de alta a CentrosDym y rfserveis en un plan con `director` y cargar sus objetivos. Yo no escribo en producción.
  - Si falta un objetivo, el Director lo dice en el diagnóstico y no inventa metas.
- **G2. Los límites de Ads no llegan en una forma que el código pueda comprobar.** Se resuelve con una capacidad estructurada en el núcleo, `registerClientLimitsProvider`, que da `{budgetMin, budgetUsual, budgetMax, cplMax, moneda, acordado}` y que registra Ads a partir de `ads_goals`.
  - Sin acuerdo, el presupuesto va a null.
  - Nada de SQL directo a tablas de otro módulo.
- **G3. El juez no está garantizado.**
  - Se llama a `reviewDeliverable(…, 'previo')` al generar. Si no hay revisión, omitida o con error, la tarjeta dice «sin revisar por el juez».
  - Contexto: un resumen de evidencias de 8.000 caracteres o menos.
  - Columnas nuevas: `model`, `ai_job_id` y `prompt_version`.
- **G4. Los límites al Jefe SEO no se aplican donde se gastan las horas.** Se aplican por código:
  - horas del plan y del ciclo = mínimo entre las del proyecto y las de la directriz;
  - las exclusiones van como claves a `blocked`;
  - el plan aprobado queda marcado como «anterior a la directriz», sin regenerarse solo;
  - caso de examen del Jefe con directrices.
- **G5. Vigencia y concurrencia sin definir.**
  - Vigente = la aprobada de mayor trimestre que no sea posterior al actual.
  - Índices únicos: uno parcial de «preparando» por cliente y otro de cliente, trimestre y versión.
  - Una «preparando» atascada caduca a los 20 minutos.
  - Aprobar = transacción condicionada a `status = 'propuesta'`.

**Medios**
- **M1.** El interruptor va en `queueAnalysis`: cubre todos los disparadores. Al encenderlo, las propuestas pendientes del estratega caducan.
- **M2. Hueco provisional.** Sin el estratega no se generan propuestas que no sean de SEO. Se declara como provisional hasta la replanificación por reglas (§4.9).
- **M3. Aprobación.**
  - Tipo `est.direccion`, con `decider: 'owner'`, techo N2 y clase `interno`.
  - La fuente no es delegable y rechaza todo lo que no venga del panel, del dueño y de una persona.
  - Hay «pedir cambios» con nota: un rechazo con motivo «cambios» cuenta como una ronda.
- **M4. Topes.**
  - Como mucho 1 estrategia al día y 3 al trimestre por cliente.
  - Antes de llamar se comprueba `gastado + estimación ≤ tope`.
  - El coste real se guarda por versión.
- **M5. Inyección.**
  - Límites y exclusiones van estructurados y los aplica el código.
  - El texto libre que llega al Jefe va envuelto como no fiable y con longitud acotada.
  - El HTML se escapa.
- **M6. Comprobaciones más sólidas.**
  - Las restricciones de la memoria del cliente las inserta el código, literales.
  - Cada meta se valida contra el rango de `proposeTargets`.
  - Los objetivos referencian `est_objectives` (no se crea un cuarto sitio); los nuevos se crean al aprobar.
- **M7.** Contador de rondas de Enric por trimestre: así se mide el criterio de «como mucho una vuelta».

**Menores**
- **m1.** `revision_trimestral` se marca como sustituido por `director`.
- **m2.** La fecha del Director la calcula el código, no `every`.
- **m3.** Ads compara con el gasto real de 30 días.
- **m4.** Si no hay directrices, el plan lo dice.
- **m5.** Examen mínimo del prompt.
- **m6.** Prueba de seguridad y proveedor `live` en el mapa.
- **m7.** Los «cambios de rumbo» quedan fuera de esta tanda, y así se dice.

## Tandas

1. **Datos y núcleo:**
   - migración `0114_est_director.sql` (tabla y prompt);
   - capacidades `clientDirectives` y `clientLimits` (Ads registra la segunda);
   - `director-rules.ts`, con las comprobaciones puras.
2. **Generación y aprobación:** cola con candado y topes, juez previo, tarjeta para Enric con «pedir cambios» y publicación de las directrices.
3. **Consumidores:** el Jefe SEO (horas mínimas, `blocked`, marca de «anterior a la directriz»), el plan de Ads (aviso de rango con gasto real) y el interruptor en `queueAnalysis`.
4. **Pantalla y cierre:** sección Director en la pestaña Estrategia, Mapa Visual, `ESTADO.md` y examen mínimo del prompt.
