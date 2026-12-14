# Modelo operativo: la IA dirige y ejecuta, las personas pilotan (13 dic 2026, v2)

> Actualización del 15 de diciembre de 2026. Las decisiones operativas vigentes y su alcance están en [Dirección](DIRECCION.md). Las previsiones históricas no autorizan cambios ni publicaciones.

**Histórico del 13 dic 2026:** **aprobado por Enric** («encárgate sin parar… termínalo todo»). En construcción por fases (§13).
Rama `feature/ejecucion-agentes`. v2 tras la auditoría de Fable (§16).
**Sustituye** a `docs/VISION-IA-EJECUTA.md`. `docs/PLAN-EJECUCION-AGENTES.md` queda como anexo técnico (404 y
redirecciones) con las fuentes de la primera investigación.

**Lo que pide Enric (13 dic 2026):**
1. Trabajo que pueda ejecutar la IA no lo hace un humano.
2. También la estrategia la propone la IA; las personas la aprueban o piden cambios.
3. Quienes manejan la herramienta son **juniors**: la herramienta usa a las personas solo para lo que la IA no puede.
4. No se empieza hasta tener claro cómo funciona todo.

---

## 0. Resumen

- Cada cliente tiene **un solo cerebro**, el *Director de cuenta* (IA): propone la estrategia trimestral de todos sus
  servicios; de ella salen los planes de cada departamento y, de ellos, el trabajo. **Sustituye** a lo que hay (no se
  suma): al encenderlo en un cliente, se apaga allí el estratega semanal.
- Cada departamento tiene su **agente** (Web, SEO, Paid Media, Contenido, Operaciones), que **prepara y ejecuta**.
- Cada departamento tiene un **piloto**. No juzga la estrategia: responde lo que el código no puede comprobar, aprueba
  lo de bajo riesgo dentro de unos límites, hace lo que la IA no puede y enseña al sistema.
- **Enric** decide la estrategia, el dinero por encima de un umbral, lo irreversible y lo que el código le sube, con
  una **carga acotada y escrita** (§7).
- Lo que el código puede comprobar **lo comprueba el código**, no una persona.
- **La IA hace, el piloto entiende:** cada tarjeta dice qué, por qué, cómo, qué resultado esperamos y cómo lo
  mediremos; semanas después le llega el resultado real. Es formación continua (§6).
- Todo se comprueba después, se puede deshacer y se mide con resultado de negocio. Lo ejecutado queda **«Pendiente de
  verificar»**: el piloto lo califica (todo bien / algo está mal → que lo corrija la IA o lo arreglé yo / deshacer / no
  puedo comprobarlo).
  Ese feedback mejora la IA cada semana y decide cuánta autonomía gana cada tipo de trabajo (§6.8-6.9).
- Los pilotos se asignan **por tipo de trabajo** (titular y suplente). El objetivo es multiplicar su productividad, no
  sustituirlos.
- **Se empieza por ejecutar de verdad** (web de rfserveis y cambios de texto) en paralelo con los cimientos mínimos; el
  Director de cuenta llega después, con datos de cómo se usan hoy los cerebros actuales.

---

## 1. Principios

1. **IA primero.** Para cada trabajo: «¿por qué no lo hace la IA?». Si el motivo no está en la lista del §3, lo hace la IA.
2. **Código antes que persona.** Lo que se puede comprobar con código (horas, precios de la ficha, idioma, marcas de
   otro cliente, cifras de un informe) lo comprueba el código. A la persona solo se le pregunta lo que no está en el sistema.
3. **Un cliente, un cerebro.** Una estrategia por cliente; los planes derivan de ella.
4. **La persona aprueba objetivos, límites y cambios concretos; la IA optimiza dentro.**
5. **El junior comprueba hechos; el juicio estratégico es del senior.** Los novatos sufren más el sesgo de
   automatización y no aprenden si solo delegan.
6. **El escalado lo decide el código** con señales objetivas (dato sin origen, tamaño del cambio, dinero, cobertura del
   verificador), no la confianza que declara la IA ni la del junior.
7. **Cada dato con su origen;** sin origen, «sin comprobar».
8. **Explicación corta y comprobable;** «¿por qué?» plegado.
9. **Medir con resultado de negocio.**
10. **La autonomía se gana con verdad de base, no con la tasa de aprobación:** muestra revisada por Enric,
    comprobaciones sin fallo y **tarjetas trampa** (errores sembrados a propósito para ver si el piloto los detecta).
11. **Cada corrección enseña** (caso de prueba del prompt).
12. **El junior aprende** con la devolución de Enric sobre la muestra.
13. **Anti-plantilla:** cada estrategia dice qué hace distinto a este cliente.
14. **Ante el cliente responde la agencia:** nada sale sin aprobación humana.
15. **Aceptar no es no saber.** La IA nunca hace sola e informa después (salvo lo interno ganado); el piloto aprueba
    sabiendo qué, por qué, cómo y qué resultado se espera, y recibe el resultado real.
16. **Solo cambios aditivos en la base de datos:** tablas y columnas nuevas; lo viejo se deja de usar, no se borra.

---

## 2. Quién es quién

### 2.1 Personas

| Rol | Quién | Qué hace |
|---|---|---|
| **Senior** | Enric. **Suplente: el agente Jefe de Gabinete con Fable 5.2** (Enric, 13 dic; Eury no lo es). En ausencia de Enric decide lo reversible y dentro de límites; lo de dinero, estrategia y lo que sale al cliente **espera a Enric**; ante una urgencia aplica la medida protectora reversible (p. ej. pausar) y avisa a Enric por Telegram. Usa otro modelo que el que propone, para no compartir sus puntos ciegos. El Gabinete ya existe (`lib/agentes/store.ts`) | Estrategia de cada cliente y cambios de rumbo; dinero por encima del umbral; lo irreversible; escalados; muestra semanal con devolución; relación estratégica con el cliente |
| **Piloto** | Eury, Mayi (Mayelin), Jesús, por tipo de trabajo | Revisa su cabina, decide dentro de sus límites y verifica el resultado |
| **Cliente** | — | Información, accesos, autorizaciones; aprueba lo que se publica con su nombre si así se acuerda |

**Pilotos por tipo de trabajo.** Reparto actualizado tras la reunión del 14 de diciembre. Las suplencias propuestas siguen sujetas a confirmación.
Cada tipo de trabajo puede tener titular y suplente.
El sistema debe comprobar los permisos efectivos antes de cada acción.

| Tipo de trabajo | Titular | Suplente | Nota |
|---|---|---|---|
| Google Ads (todo) | Eury | Enric | Experta en PPC |
| I+D IA | Por confirmar para cada iniciativa | Enric | Apoyo puntual de Eury solo si es compatible con Ads. Sin ampliar sus permisos. |
| Artículos SEO del blog | Mayi | Jesús | |
| Artículos de *link building* | Mayi | Jesús | Publicar en webs de terceros es trabajo de persona (P2/P7): la IA lo escribe, Mayi lo envía |
| Mantenimiento web (plugins, actualizaciones) | Por confirmar | Por confirmar | Mayelin deja esta tarea. Un aviso a Jesús no implica que la ejecute en toda la cartera. |
| Edición de vídeo | Mayi | — | Persona (P6) mientras no haya herramienta fiable; la IA prepara guion, cortes y subtítulos |
| Trabajo de apoyo | Según encargo | Según encargo | Comprobar si existe una alternativa automatizada. |
| Desarrollo web y cambios en landings | Jesús | Mayi | |
| Otros artículos | Mayi | Por confirmar | Los textos de las landings corresponden a Jesús. |

**Objetivo con las personas (Enric):** no se sustituye a nadie; se **multiplica su productividad**. Cada piloto pasa de
hacer el trabajo a dirigir mucho más trabajo del que podía hacer. Se mide con los minutos de piloto por tarea (§9), que
el sistema registra solo, sin partes de horas.

Nota: Eury es experta en PPC (`CLAUDE.md`); Jesús, el más antiguo, es junior. Los límites de cada piloto se fijan por
persona y tipo, no por la etiqueta «junior» (decisión 3 del §14).

### 2.2 Agentes

| Agente | Qué hace | Base actual |
|---|---|---|
| **Director de cuenta** | Diagnóstico consolidado, estrategia trimestral multi-servicio, cambios de rumbo, informe mensual, cierre trimestral | Nuevo **como capa por cliente**, encima de lo que hay: da objetivos y límites al plan del Jefe SEO y al plan de Ads. Reutiliza los expedientes del estratega y del Jefe |
| **Agente SEO** | Plan maestro (Jefe SEO, 12-24 meses, versionado), ciclos y plan de mejora | `lib/seo/jefe`, `lib/seo/estrategia`, `lib/seo/plan` (se mantienen) |
| **Agente Paid Media** | Revisión de planificación, términos, negativas, recursos y anuncios preparados, informes, predicción frente a resultado | `lib/ads/plan.ts`, `terms.ts`, `revision.ts`, `writes.ts`, `ads_outcomes` |
| **Agente Web** | Cambios en webs con vista previa, comprobación y deshacer | `lib/web/*`, conector WordPress |
| **Agente de Contenido** | Mapas, briefs, redacción, borradores, publicar con «Hazlo» | `lib/seo/contenido/briefs.ts` |
| **Agente de Operaciones** | Peticiones → trabajo, reparto, plazos, ausencias, capacidad del equipo | `lib/operaciones/*` |
| **Juez / crítico** | Revisa con otro modelo la estrategia y lo que sale al cliente | **Ya existe** el juez de calidad (`lib/ai/quality/judge.ts`); se amplía |
| **Verificador** (código) | Comprueba cada ejecución; si falla, deshace y avisa | `registerActionVerifier`, `checkChange` (se amplía con captura y móvil) |

---

## 3. Lo que solo puede hacer una persona (lista cerrada)

| # | Trabajo | Motivo |
|---|---|---|
| P1 | Hablar con el cliente (llamadas, reuniones, negociar) | Relación y responsabilidad |
| P2 | Aprobar lo que sale al cliente o a terceros | Responde la agencia |
| P3 | Decidir dinero **por encima del umbral** (cambiar el presupuesto total, contratar, superar un X % del acordado). Dentro del presupuesto y del acuerdo de objetivos de Ads, decide el piloto | Riesgo económico |
| P4 | Aprobar la estrategia y los cambios de rumbo (Enric) | Juicio y responsabilidad |
| P5 | Accesos: altas, verificaciones, doble factor, instalar el plugin | Credenciales e identidad |
| P6 | Material que la IA no puede producir (fotos, vídeos, información interna del cliente) | Físico |
| P7 | Lo que aún no tiene conexión de escritura (hosting, caché, plugins, GoHighLevel…), **con el trabajo preparado** | Temporal: encoge con cada conexión |
| P8 | Responder lo que el código no puede comprobar y enseñar al sistema | Supervisión |
| P9 | Decidir cuando la IA no sabe, con la pregunta concreta que formula | Ambigüedad |

---

## 4. El ciclo de vida de un cliente

✅ existe · 🟡 a medias · ❌ no existe.

### 4.1 Alta
- **IA:** ficha desde web, Search Console, Ads e internet (✅); expediente SEO (✅ Haiku); preguntas al cliente (✅);
  objetivos iniciales con su origen; lista de accesos que faltan.
- **Piloto:** consigue los accesos (P5); responde lo que no está en el sistema.
- **Enric:** contrato (horas, servicios, cuota) y envío de preguntas (P2).
- **Cliente:** responde y da accesos. La gestión de su web ya la cede con el contrato: no se pide autorización aparte
  por tipo de cambio (Enric, 13 dic).

### 4.2 Diagnóstico
- **Reglas:** salud web, hallazgos, señales, caídas por capas, diagnóstico de Ads (✅).
- **Director:** diagnóstico consolidado con origen de cada dato (❌; hoy disperso por módulos).

### 4.3 Estrategia trimestral
- **Director:** objetivos de negocio con meta (✅ `proposeTargets`), límites (horas, presupuesto de Ads, lo que el
  cliente no quiere), tesis diferencial, líneas por servicio, reparto de horas, hipótesis, riesgos y alternativa
  descartada. En SEO **da los objetivos y límites al plan maestro del Jefe** (✅ se mantiene, con versiones, cambios por
  conversación y revisión); en Ads, al plan de Ads (🟡 hoy por reglas, sin estrategia).
- **Juez** (otro modelo): siempre.
- **Código:** comprueba horas (✅ `validatePlan`, `fitToHours`), presupuesto y datos con origen.
- **Pilotos:** responden lo que el código no puede (¿hay algo del cliente que el sistema no sabe?).
- **Enric:** aprueba, pide cambios o rechaza. Si no decide en el plazo, **sigue vigente la estrategia anterior** (no se
  para el trabajo).
- **Escalonado:** los clientes se reparten en tres cohortes para no concentrar las estrategias al cambiar de trimestre.

### 4.4 Plan del mes
- **Reglas:** cada plan deriva de la estrategia (✅ ciclos SEO desde el plan maestro; 🟡 Ads). El lote mensual de los dos
  primeros ciclos lo sigue aprobando un administrador, como hoy.
- **Agente de Operaciones:** comprueba la **capacidad del equipo** (no solo las horas del cliente) y avisa si no cabe.

### 4.5 Ejecución
Cada trabajo (del plan, de un hallazgo o de una petición) pasa por:
1. **Ejecuta la IA:** hay herramienta con vista previa, comprobación y deshacer → «Hazlo» → ejecuta → comprueba → registra.
2. **Prepara la IA:** falta la conexión → la persona aplica (P7).
3. **Persona** (§3).
Quién aprueba: §5. Aspecto de la tarjeta: §6.

### 4.6 Peticiones fuera de la estrategia
Correos, notas, vídeos del cliente o de Enric. El agente de Operaciones las convierte en trabajo (✅ notas y correos →
encargos). Si caben en la estrategia, siguen el 4.5. Si no caben (horas o rumbo), el Director lo dice y Enric decide.
Convertir una petición en cambios concretos en la web («antes → después» con la cita literal y remitente contrastado)
llega con M5.

### 4.7 Incidencias urgentes
Web caída, hackeo, cuenta de Ads sin servir, gasto desbocado (✅ detectores). Avisan al piloto y a Enric; si nadie
responde en el plazo, sube al suplente. Lo que se puede hacer sin riesgo (pausar por página caída) se prepara para un
clic.

### 4.8 Medición
- **Reglas:** hipótesis por cambio y veredicto en su ventana (✅ intervenciones en SEO y Estrategia; ✅ `ads_outcomes` en
  Ads, falta el puente al núcleo). Lectura de cada línea del trimestre (❌ columnas vacías).
- **Al Director:** las tendencias por técnica ya llegan al Jefe SEO (✅) y el antes y después al estratega (✅); falta que
  la lectura del trimestre llegue a la estrategia siguiente (❌).

### 4.9 Replanificación semanal
- **Reglas** (ICE, horas, evidencia; ✅ ya existen) reordenan la semana dentro de la estrategia. El Director con Opus solo
  entra **por disparador** (alerta, caída, objetivo en riesgo; ✅ `maybeAlertAnalysis`), no cada semana.

### 4.10 Informe mensual
- **Código + plantilla** (✅ informes por servicio) y Sonnet para el texto consolidado (❌ informe único). Las cifras las
  comprueba el código.
- **Aprueba el envío:** Enric o el piloto autorizado (P2).

### 4.11 Revisión trimestral, renovación y baja
- **Director:** cierre (qué hipótesis se cumplieron) y estrategia siguiente (❌).
- **Renovación o riesgo de baja:** aviso con antelación (✅ `churnRisk` en Ads; ❌ general).
- **Baja:** revocar claves de la web, parar procesos, archivar (❌ lista de baja).

### 4.12 Cosas que se rompen
- **Cliente que no responde o no da accesos:** recordatorios y, tras el plazo, la línea pasa a «bloqueada por el cliente»
  y lo dice el informe.
- **Cambios hechos fuera de la herramienta:** el rastreo y el historial de Ads los detectan (✅ cambio ajeno en Ads);
  el plan se recalcula.
- **Piloto ausente:** sus tarjetas pasan a Enric o al suplente (✅ ausencias en Operaciones).
- **ClickUp:** mientras exista, el trabajo de persona sigue llegando como tarea; la cabina es la bandeja de decisiones.
  No hay dos bandejas para lo mismo.

### 4.13 Aprendizaje
Rechazos con motivo → casos de prueba (✅ base); resultados → tendencias (✅) → estrategia siguiente (❌); verdad de base
para la autonomía (§1.10).

---

## 5. Quién aprueba qué

La decide el código con estas reglas. Se construye **extendiendo los aprobadores delegados que ya existen**
(`lib/operaciones/approvals.ts`, `ops_approval_policies`), no con un sistema nuevo.

| Decisión | Ejemplos | Aprueba |
|---|---|---|
| **Interno** | Reasignar, fechas, ordenar, borradores | Piloto; automático solo tras ganarlo con verdad de base |
| **Cambio en web o cuenta de cliente** — nueva subclase *publicar acotado*: con verificador, deshacer probado y tope de tamaño. **No hace falta autorización aparte del cliente:** el contrato ya nos cede la gestión de su web (Enric, 13 dic) | Textos, enlaces, imágenes, alt, meta, negativas | **Piloto** con límites; fuera de los criterios → Enric |
| **Borrar y redirigir, reversibles por diseño** (Enric, 13 dic) | Borrar una página o un artículo; redirecciones | **Piloto.** Antes de borrar, el sistema **siempre** guarda una copia restaurable (en WordPress/Elementor, un duplicado en borrador). Las redirecciones se pueden quitar; empiezan como temporales y pasan a definitivas tras comprobarlas (anexo) |
| **Dinero dentro del presupuesto y del acuerdo** | Ajustes de puja dentro del CPL acordado | **Piloto** de Paid Media (Eury) |
| **Dinero por encima del umbral** | Cambiar el presupuesto total, superar un 20 % lo acordado, contratar | **Enric** |
| **Sale al cliente** | Informes, correos, contenido nuevo publicado | Al principio, Enric; después, el piloto que se lo gane |
| **Sin copia ni deshacer posible** | Lo que no tenga vuelta atrás (p. ej. borrar algo sin copia) | **Enric**; el sistema intenta antes convertirlo en reversible |
| **Estrategia y cambios de rumbo** | Estrategia trimestral, nuevo objetivo | **Enric** |

**Siempre pasa por Enric (Enric, 13 dic):** lo sensible, sobre todo **presupuesto y dinero**; además la estrategia, lo
que sale al cliente mientras no se delegue y lo que no tenga vuelta atrás. Todo lo demás, el piloto.

**Sube a Enric aunque sea del piloto** si: hay un dato sin origen; el juez discrepa; el cambio supera el tope de tamaño o
de dinero; el cliente está en sus primeras 4 semanas; el piloto falló tarjetas trampa en ese tipo; el piloto pulsa
«Subir a Enric».

**Cambio de seguridad:** hoy las herramientas web del agente cuentan como «enviar», las clases humanas no se delegan y
«publicar en la web de un cliente sin su aprobación» está en la lista de lo que nunca se hace. La subclase *publicar
acotado* con sus criterios, junto con la cesión de la gestión de la web en el contrato del cliente, es lo que lo hace
compatible. Se audita aparte
antes de activarlo. `lib/auth/` no se toca (línea roja 3).

---

## 6. La tarjeta: la IA lo hace, el piloto lo entiende y aprende

**Regla de Enric (13 dic 2026):** la IA ejecuta, pero **el piloto nunca acepta a ciegas** y **la IA nunca hace las cosas
sola para informar después** (salvo lo interno que se haya ganado el automático). Toda tarjeta sirve para tres cosas a
la vez: **(1)** que la IA lo haga, **(2)** que el piloto lo apruebe sabiendo lo que aprueba y **(3)** que el piloto
aprenda (formación continua). El piloto no trabaja: acepta. Pero aceptar no es no saber.

### 6.1 Las cinco partes de toda tarjeta

| Parte | Qué dice | Cómo se ve |
|---|---|---|
| **1. Qué** | El cambio exacto y cómo quedará | Antes → después (texto, captura o el artículo entero) |
| **2. Por qué** | El dato que lo justifica, con su origen, y cómo encaja en la estrategia del cliente | 1-3 líneas con enlaces a la fuente |
| **3. Cómo** | Los pasos que haría un experto, que son los que va a dar la IA | Lista corta de pasos (es la parte que enseña) |
| **4. Resultado esperado** | Qué debería pasar, en qué métrica, cuánto y en cuánto tiempo | Una línea: «top 10 para "x" en 8 semanas» |
| **5. Cómo lo mediremos** | Qué mira el sistema y cuándo vuelve con el veredicto | Fecha del veredicto |

Debajo: lo que el sistema ya ha comprobado (✓ precios = ficha, ✓ idioma, ✓ cabe en móvil…) y los botones
**[Hazlo] [Cambiar] [No, porque…] [Subir a Enric]**.

Presentación: las partes 1, 4 y 5 siempre a la vista; 2 y 3 en una línea con «ver más». Para el piloto nuevo se abren
desplegadas; a medida que gana calibración en ese tipo de trabajo, se pliegan (se ajusta por persona y tipo). Es la
excepción escrita al presupuesto de texto de `contenido-interfaz`: aquí el texto es formación, no adorno.

### 6.2 La lección se cierra con el resultado

Cuando llega la fecha del veredicto, el piloto recibe la **vuelta**: «El cambio que aprobaste el 15 de enero: esperábamos
X; ha pasado Y. Se cumplió / no se cumplió / no se puede saber aún (motivo)». Si no se cumplió, qué ha cambiado la IA por
eso. Así el piloto ve con sus propios casos qué funciona y qué no. Base existente: intervenciones con hipótesis
(`lib/core/interventions.ts`), veredicto en su ventana (`lib/core/measure.ts`) y tendencias por técnica de la agencia
(`lib/core/technique-trends.ts`), que ya alimentan el plan de mejora y el Jefe SEO. Falta enseñárselo al piloto y que
llegue a la estrategia de cada cliente.

Una vez al mes, cada piloto recibe su resumen: lo que aprobó, qué funcionó, qué no, y qué aprendió el sistema.

### 6.3 Ejemplos concretos (ilustrativos)

**Web · cambio en una landing (Agente Web → piloto Jesús)**
- **Qué:** 6 textos de la landing «Poblenou» de Club Pilates: antes → después.
- **Por qué:** la promoción de diciembre terminó (ficha del club, actualizada el 2 dic); la landing recibe el 40 % del
  tráfico de la campaña de Ads de Poblenou y promete una oferta que ya no existe.
- **Cómo:** editar los 6 bloques de texto en Elementor sin tocar el diseño; copia de seguridad antes; vaciar la caché
  de esa página; comprobar en escritorio y móvil.
- **Resultado esperado:** que no haya quejas por la oferta; conversión de la landing igual o mejor (hoy 4,1 %).
- **Medición:** conversión de la landing a 14 y 28 días frente a las 4 semanas anteriores.

**Contenido · el artículo de hoy (Agente de Contenido → piloto Mayelin)**
- **Qué:** el artículo ya escrito, con título, texto, imagen, enlaces y schema, tal como quedará publicado.
- **Por qué este y por qué hoy:** es el satélite 3 de 6 del pilar «Pilates para embarazadas»; cubre la intención
  informativa «¿es seguro hacer pilates en el primer trimestre?» (720 búsquedas/mes, ninguna página nuestra en el top 50).
  Toca hoy según el calendario de la estrategia del trimestre.
- **Cómo:** se publica en el blog; enlaza al pilar y a la landing transaccional «Clases de pilates prenatal»; el pilar
  recibe un enlace de vuelta; se envía a indexar.
- **Resultado esperado:** top 20 para la consulta principal en 6 semanas y top 10 en 12; +5 % de clics a la landing
  transaccional desde el blog.
- **Medición:** Search Console de esa URL a 6 y 12 semanas; clics internos hacia la landing.

**SEO técnico · 404 (Agente Web → piloto Jesús).** Ver el anexo `PLAN-EJECUCION-AGENTES.md`: la IA clasifica la causa
(enlace roto, página borrada por error, URL con historia o spam) y propone el arreglo de cada una.

**Paid Media · negativas (Agente Paid Media → piloto Eury)**
- **Qué:** 14 términos como negativos en la lista «[Kijutech] Genéricos».
- **Por qué:** 92 € en 30 días sin ninguna conversión; ejemplos de términos y por qué no encajan con los servicios del
  cliente.
- **Cómo:** añadir a la lista compartida (afecta a 3 campañas); comprobar con la vista previa de Google que no bloquea
  términos que convierten.
- **Resultado esperado:** −90 € al mes de gasto inútil sin bajar las conversiones.
- **Medición:** gasto y conversiones de esas campañas a 14 y 30 días.

**Estrategia · el trimestre (Director de cuenta → Enric, con los pilotos en copia)**
- Las mismas cinco partes a escala de trimestre: objetivos, por qué (diagnóstico), cómo (líneas de trabajo y
  calendario), resultado esperado (metas) y cómo se medirá. Los pilotos la leen: es la formación sobre el porqué de todo
  lo que aprobarán en los tres meses siguientes.

### 6.4 Segunda verificación en las tareas importantes (decisión de Enric, 13 dic 2026)

Al pulsar «Hazlo» en una tarea de riesgo medio o alto (o compleja: muchas filas, web de cliente, sale al cliente,
estrategia), la tarjeta no se ejecuta aún: aparece una **segunda verificación** que da la oportunidad de pararse
(«espera, no la leí bien»).

Para que no se convierta en otro clic automático (un «¿seguro? Sí» se aprende a pulsar sin leer), la verificación pide
**una respuesta que solo se sabe si se ha leído la tarjeta**, generada por código a partir de la propia tarjeta:
- elegir entre tres opciones **qué resultado esperamos** (parte 4), o **por qué** se hace (parte 2), o **qué fila** es la
  de más riesgo;
- si acierta → se ejecuta; si falla → se le enseña la respuesta correcta con la parte de la tarjeta que la explica y
  vuelve a la tarjeta (no se ejecuta). Sin castigo: es formación.

En las tareas simples y de bajo riesgo no hay segunda verificación (sería fricción sin beneficio). Qué tareas la llevan
lo decide el código por tipo y riesgo; se puede ajustar por piloto (más al principio, menos al ganar calibración).

### 6.5 Tarjetas trampa (decisión de Enric, 13 dic 2026: se mantienen)

- El sistema siembra de vez en cuando una tarjeta con un error deliberado y plausible (p. ej. un precio que no coincide
  con la ficha, un artículo que enlaza a la landing equivocada, una negativa que bloquea un término que convierte).
- **Nunca ejecuta nada:** está marcada en el sistema y el ejecutor la rechaza siempre, la apruebe quien la apruebe.
- Pasa por la **segunda verificación** como cualquier tarea importante.
- Si el piloto la **rechaza** o la **sube a Enric**: se le dice que era una trampa y que la detectó bien.
- Si la **acepta** tras la verificación: mensaje de alerta inmediato: *«Has aprobado una tarea que no era correcta. Era
  una prueba del sistema para comprobar que se revisa lo que se aprueba. El error estaba aquí: […]. Se ha notificado a
  Enric.»* Se le enseña el error (formación) y **se notifica a Enric**.
- Frecuencia baja y adaptativa (orientativo: 1 de cada 30-50 tarjetas; más si falla, menos si las detecta). Nunca en
  incidencias urgentes. Se reparten entre tipos de trabajo para medir cada tipo.
- El equipo sabe que existen desde el primer día (se explica en M0).
- Cuenta en la calibración del piloto (§9) y decide cuánta autonomía tiene en cada tipo.

### 6.6 Qué se mide del piloto (y se le explica)

- Lo que aprueba, lo que cambia y lo que rechaza, con su motivo.
- Aciertos y fallos de la segunda verificación.
- Tarjetas trampa detectadas y no detectadas.
- La muestra que revisa Enric con su devolución.
- Cómo verifica lo ejecutado (§6.8): a tiempo o no, y si un «todo bien» lo contradice después la muestra de Enric o el
  verificador.
- Minutos por tarea (abrir la tarjeta → «Hazlo»; verificación).

### 6.7 El mismo sistema en cada tipo de trabajo (13 dic 2026, de acuerdo con Enric)

El sistema es el mismo en todos los departamentos. Cambia el contenido: qué cuenta como importante, qué se pregunta,
qué trampa es plausible y cuándo vuelve el resultado.

| | Web (Jesús) | Google Ads (Eury) | Contenido/SEO (Mayi) | Mantenimiento web (por confirmar) |
|---|---|---|---|---|
| Tarjeta típica | 5 redirecciones de 404; textos de una landing | 20 negativas; pausar un anuncio | El artículo del día | Actualizar 4 plugins |
| Segunda verificación | Siempre que toca la web de un cliente | Si mueve dinero o tiene muchas filas | Si se publica o cambia una página que ya posiciona | Si un plugin es de los que rompen (constructor, caché, formularios) |
| Pregunta de ejemplo | «¿A qué página va esta redirección?» | «¿Qué término tiene más riesgo?» | «¿Qué intención de búsqueda cubre?» | «¿Qué plugin puede romper la web?» |
| Trampa de ejemplo | Redirección a una página que no tiene nada que ver | Excluir un término con conversiones | Artículo que compite con un pilar existente | — (no se siembran trampas en trabajo que hace la persona) |
| Verificación tras ejecutar (§6.8) | Ver la página en móvil y escritorio | Ver que no bajan impresiones de términos buenos (48 h) | Ver la entrada publicada y sus enlaces | Navegar 3 páginas clave y enviar un formulario de prueba |
| Resultado (§6.2) | 1-2 semanas | Días | 6-12 semanas | Inmediato (web estable) |

**Google Ads en concreto:** Eury es experta, así que sus tarjetas se pliegan antes y la tarjeta le explica el porqué
en esa cuenta, no PPC. En su caso, la trampa no mide si sabe, sino si sigue mirando (el riesgo de un experto es la
confianza excesiva). Es el departamento con el resultado más rápido (`ads_outcomes`), así que es donde antes se gana
(o se pierde) autonomía. Las tarjetas con muchas filas preguntan por la fila de más riesgo. La trampa puede ser una
sola fila mala dentro de un lote bueno. Nunca llega a Google: G2 la bloquea antes.

**Dos reglas comunes:**
- La trampa tiene que poder detectarse con lo que muestra la tarjeta (las 3 conversiones del término se ven en su fila).
- En urgencias no hay segunda verificación ni trampas.

### 6.8 Después de «Hazlo»: la tarea queda pendiente de verificar (propuesta de Enric, 13 dic 2026)

Cuando la IA ejecuta, la tarea **no** se cierra: pasa a **«Pendiente de verificar»** y el piloto califica el trabajo de
la IA. Hay **dos comprobaciones distintas** que no deben mezclarse:

| | Comprobación de la ejecución | Comprobación del resultado |
|---|---|---|
| Pregunta | ¿Se hizo bien? | ¿Funcionó? |
| Quién | Primero el código (verificador); después el piloto | El sistema (§6.2) |
| Cuándo | En horas (plazo orientativo: 24-48 h) | En semanas |

En Ads, «todo bien» a las 48 h solo dice que el cambio está hecho y no ha roto nada visible: es una verificación de
**ejecución**, nunca un veredicto de resultado, que llega aparte con `ads_outcomes`.

**1. Primero el código, después la persona.** El verificador comprueba lo comprobable: la página responde, el texto
nuevo está, la redirección da el código correcto, la negativa existe en Google. Al piloto le llega solo lo que el código
no puede ver, como una **lista guiada de 2-4 comprobaciones con enlace directo** («abre la landing en el móvil: ¿el bloque
de precios se lee bien?»), no un «revísalo». Objetivo: 2-5 minutos por tarea.

*Lo que hay hoy y lo que falta (auditoría Fable, comprobado en el código):*
- La comprobación web solo mira texto y enlaces del HTML (`lib/web/rules.ts`); captura y móvil están por hacer.
- Si la comprobación falla, hoy **no** se deshace sola: queda «Aplicado con avisos» (`lib/web/service.ts`). Deshacer
  solo es nuevo y solo debe restaurar si nadie ha tocado la página después (si no, restaurar la copia entera se llevaría
  también otros cambios).
- En Ads, el deshacer existe solo para negativas (`lib/ads/writes.ts`) y solo para quien tiene permiso de escritura.

**2. Los botones (los tres de Enric, agrupados para que sea simple):**

| Botón | Qué pide | Qué hace el sistema |
|---|---|---|
| ✅ **Verificado: todo bien** | Nada más | Cierra la verificación de la ejecución; el resultado llega después (§6.2) |
| ⚠️ **Algo está mal** | Categoría + una frase, y elegir: **«que lo corrija la IA»** (por defecto) o **«ya lo he arreglado yo»** (+ minutos) | Si lo corrige la IA: tarjeta corregida que el piloto aprueba como cualquier otra (corregir también lo hace la IA, §1.1). Si lo arregló el piloto: se guarda lo que hizo; detectar el cambio exacto solo (comparar con la copia en web, historial de cambios en Ads) **es nuevo, se construye** |
| ↩️ **Deshacer** | Categoría + por qué | Deshace con la copia (web) o el deshacer de G2 (negativas). Si no se puede (un artículo ya indexado, un cambio de Ads sin deshacer), ofrece lo que sí existe (despublicar, retirar) y sube a Enric |
| ⏸ **No puedo comprobarlo** | Por qué | Pasa al suplente o a Enric; no cuenta como «todo bien» |

- **Categorías fijas por tipo de trabajo** (dato incorrecto, tono o estilo, diseño o maquetación, enlace, intención de
  búsqueda, no era lo que pidió el cliente, roto o técnico, otro). Si «otro» pasa del 30 % en un tipo, se revisan las
  categorías. El texto libre va además (una o dos frases); también se puede dictar por Telegram.
- **Sin verificar no es «todo bien».** Pasado el plazo, recordatorio; después, al suplente.
- **El «todo bien» también se comprueba:** la muestra semanal de Enric (un número fijo pequeño, no un porcentaje)
  incluye tareas marcadas «todo bien»; si una estaba mal, cuenta como una trampa no detectada.
- **Trabajo que hace la persona (P6/P7, como actualizar plugins):** no se lo verifica ella misma para la
  calibración. Lo comprueba el código cuando puede (la web sigue respondiendo, los formularios funcionan) y entra en la
  muestra de Enric.
- **Titular y suplente:** cuenta en la calibración de quien pulsa, no del titular.
- **Nunca se siembran errores reales** en webs o cuentas de clientes para probar la verificación. Las trampas son solo
  de aprobación (§6.5).
- **Sin castigo por informar, de verdad:** avisar de un fallo («algo está mal», «deshacer») baja la nota **de la IA** de
  ese tipo, nunca la del piloto. Por eso hay dos escaleras separadas (§6.9).
- **No es vigilancia:** los minutos por tarea y si se abrieron los enlaces de la lista se usan **solo en agregado** (por
  tipo de trabajo, para medir la productividad del sistema), nunca como alarma sobre una persona ni para meter prisa.
  Se explica así en M0.

**Dónde se guarda:** tabla nueva del núcleo de **verificaciones** (piloto, cliente, tipo de trabajo, botón, categoría,
texto, minutos, sin borrado a los 90 días y con varias verificaciones por tarea). `agt_corrections` **no sirve** como
almacén: no tiene piloto, cliente, tipo, categoría ni minutos; descarta los «todo bien» (sin ellos no hay porcentajes);
una segunda intervención en la misma tarea pisa la primera; con «Agencia: aprender» apagado no guarda nada, y su limpieza
vacía los datos a los 90 días. Lo negativo («algo está mal», «deshacer») se copia además a `agt_corrections` para su
circuito de reglas (respetando su interruptor).

### 6.9 Del feedback a la mejora, y de la mejora a la autonomía

**Lo que ya existe y cuánto sirve (comprobado en el código):** hay **dos circuitos distintos**.
- **Correcciones → reglas** (`lib/agentes/learning/corrections.ts`): parte de las correcciones humanas y Haiku redacta
  reglas para el agente. **Es la base del bucle**, con dos cambios: su prompt da por hecho que corrige Enric (pasa a
  saber qué piloto y en qué tipo) y lee de la tabla de verificaciones.
- **Mecánico de prompts** (`lib/ai/quality/mechanic.ts`): agrupa los suspensos **del juez**, no las correcciones de los
  pilotos, y solo propone un arreglo si el tipo de entregable sabe convertir el fallo en caso de examen (`evalCase`).
  **Hoy ningún tipo lo implementa.** Convertir las correcciones en casos de examen requiere escribir `evalCase` tipo a
  tipo: es trabajo presupuestado, empezando por los tipos con más volumen (artículos, negativas).

**El bucle (semanal, por tipo de trabajo):**
1. **Agrupar:** el código cuenta por categoría y agrupa los textos parecidos (embeddings, sin modelo caro).
2. **Proponer:** el agente del departamento propone una mejora concreta con las cinco partes de toda tarjeta (cambio
   de regla, de prompt, de la lista guiada o de la plantilla). Ejemplo: «3 de 11 artículos: Mayi corrigió el enlace a la
   landing → la regla de enlaces internos cambia así».
3. **Examen:** cuando el tipo ya tiene `evalCase`, el caso corregido entra en el examen y el arreglo lo pasa antes de
   activarse (regla de `CLAUDE.md`).
4. **Aprobar y aplicar mejoras.** Ver los límites de [Dirección](DIRECCION.md) y los permisos vigentes. Aplicar un arreglo de prompt exige
   super_admin: se añade un permiso nuevo en `lib/auth/permissions.ts` (lo único que se permite tocar ahí). La mejora
   sigue pasando su examen antes de activarse. A Enric solo le llega si toca dinero o estrategia.
5. **Cerrar el bucle con el piloto:** «Tu comentario del 3 de febrero cambió esto».

**Dos escaleras separadas (para que informar nunca perjudique al piloto):**

| Escalera | Qué mide | Con qué | Qué decide |
|---|---|---|---|
| **A · Calidad de la IA por tipo de trabajo** | Si la IA hace bien ese tipo | «Algo está mal», deshaceres, fallos del verificador | Cuánto se verifica después: **todo** → **muestra** (1 de cada 5) |
| **B · Calibración del piloto por familia de trabajo** | Si el piloto revisa de verdad | Trampas, segunda verificación, «todo bien» desmentidos por la muestra de Enric | Cuánto se le enseña y se le pregunta: tarjeta desplegada o plegada; segunda verificación siempre o solo en riesgo alto |

- **A sube** con 30+ tareas verificadas del tipo en una ventana de 90 días, < 10 % de «algo está mal», 0 deshaceres por
  rotura. Un deshacer por rotura la baja. En nivel de muestra, la tasa se calcula sobre la muestra: con pocas tareas, el
  margen de error es grande y se dice.
- **B se mide por familia** (web, contenido, Ads), no por tipo: con una trampa cada 30-50 tarjetas no se llega a 5
  trampas por tipo en meses. En los meses de poco volumen, la frecuencia de trampas sube hasta tener al menos 3 por
  familia y trimestre. **Sin muestra suficiente, no se sube:** se queda desplegada y con segunda verificación.
- **Lo que nunca cambia:** lo que toca al cliente **siempre necesita «Hazlo»** (principio 15). Solo lo interno puede
  pasar a automático, y por decisión de Enric por tipo.
- **Esta escalera manda.** `lib/operaciones/trust.ts` sube por tasa de aprobación (95 % de 30), que el principio 10
  prohíbe, y solo cuenta decisiones del dueño: no se aplica a los pilotos ni a estos tipos de trabajo.

**Para M1, la versión simple:** los cuatro botones con categoría y una muestra fija de Enric. Las escaleras y el bucle
automático se encienden cuando haya volumen medido; hasta entonces todo queda en nivel 1 y el bucle lo hace Eury a mano
con el listado semanal.

---

## 7. La carga de cada persona

**Piloto (cada día):** excepciones → tarjetas de su departamento → trabajo de persona → preguntas de la IA.

**Enric — presupuesto escrito, objetivo ≤ 5 h/semana** (estimación de la auditoría con 30 clientes; con 52 serían
7-10 h si no se reduce):

| Concepto | Cómo se acota | h/semana |
|---|---|---|
| Estrategias trimestrales | Cohortes escalonadas; si no decide a tiempo, sigue la anterior | ~1-1,25 |
| Muestra de pilotos | Proporcional al riesgo, no un número fijo; más al principio, menos al ganar calibración | ~1 |
| Escalados | Umbrales de dinero y tamaño; suplente | ~1-2 |
| Informes al cliente | Delegados al piloto autorizado cuando su calibración lo permita | ~0,5-1 |
| Verificación (§6.8-6.9) | Suplencia de Ads e I+D, «no puedo comprobarlo», lo que no se puede deshacer; muestra fija y pequeña | ~0,5-1 |

Con esta fila, la suma llega a 4-6,25 h: el presupuesto de 5 h solo se cumple si los escalados quedan en la parte baja.
Es lo primero que mide M1.

Si se pasa del presupuesto dos semanas seguidas, el sistema lo avisa y propone qué delegar.

**Qué clientes tienen Director:** primero los dos pilotos; después por nivel u horas contratadas (decisión de Enric).

---

## 8. Ejecución: qué puede hacer cada agente hoy

| Departamento | Ejecuta ya | Prepara (la persona aplica) | Falta para ejecutar |
|---|---|---|---|
| Web (WordPress) | Nada en real (conector construido, nunca probado) | Todo | Prueba real; luego, por pasos: meta SEO, imágenes, redirecciones, menús, plugins (cada permiso con su prueba) |
| Contenido | Borrador en WordPress | Publicar | Publicar con «Hazlo» |
| Paid Media | Negativas, deshacer negativas, pausar y reanudar campañas por web caída (construidas, apagadas) | Todo lo demás | **Todo lo que hace un experto** (§8.1, Enric, 13 dic) |
| Local (ficha de Google) | — | Reseñas, horarios | Código de escritura (el permiso ya está) |
| Operaciones | Encargos, reasignar, fechas, ausencias | — | — |
| Altas repetitivas | — | Checklist | WordPress + GoHighLevel con escritura |

Contrato de toda herramienta de escritura: vista previa en filas, comprobación, deshacer, clase de acción. Se amplía
`ChangeExecutor`. En Ads, **G2 se amplía sin saltárselo**: cada tipo nuevo de cambio entra por el mismo camino (billete
de confirmación, prueba previa con `validateOnly`, registro y deshacer).

### 8.1 Google Ads: todo lo que hace un experto (Enric, 13 dic 2026)

**Regla:** todo lo que se modifica y comprueba en una cuenta de Google Ads lo hace la IA, no Eury. Eury pilota: aprueba
con «Hazlo», verifica y enseña. El objetivo es que al cliente le vaya cada vez mejor. Hoy solo están construidas las
negativas y pausar o reanudar campañas por web caída; el resto se construye.

| Familia | Qué hace la IA | Deshacer | Aprueba |
|---|---|---|---|
| **Palabras clave** | Añadir (con concordancia), pausar las que gastan sin convertir, cambiar concordancia, negativas (ya existe) | Volver al estado anterior; las nuevas se pausan | Eury |
| **Términos de búsqueda** | Pasar términos buenos a palabras clave y malos a negativas | Ídem | Eury |
| **Anuncios** | Redactar anuncios nuevos, pausar los flojos, probar variantes | Pausar el nuevo / reactivar el viejo | Eury. **Ojo:** en Google, editar un anuncio crea uno nuevo y pierde su historial; la tarjeta lo dice |
| **Recursos** | Extensiones (enlaces, textos destacados, llamada), imágenes, recursos de Performance Max | Quitar o reactivar | Eury |
| **Pujas y objetivos** | Ajustar pujas, CPA o ROAS objetivo, ajustes por dispositivo, horario o ubicación | Volver al valor anterior | Eury **dentro del acuerdo**; si sube el gasto previsto por encima del umbral → Enric |
| **Presupuestos** | Mover presupuesto entre campañas sin cambiar el total | Volver al reparto anterior | Eury; **cambiar el total o pasar de un 20 % → Enric** |
| **Estrategia de puja y campañas nuevas** | Cambiar de estrategia de puja; crear campañas o grupos | Volver o pausar | Cambiar la estrategia de puja: Eury con segunda verificación. Campaña nueva (dinero nuevo): Enric |
| **Segmentación** | Ubicaciones, horarios, audiencias, exclusiones | Volver al anterior | Eury |
| **Conversiones** | Crear o corregir conversiones; cambiar cuáles cuentan para la puja | Volver al anterior | Eury con segunda verificación (cambia lo que optimiza Google) |
| **Pausar y reanudar** | Campañas, grupos, anuncios y palabras clave | Reanudar o pausar | Eury (ya existe por web caída) |

**Lo que comprueba el código antes y después** (no Eury):
- Antes: la prueba de Google (`validateOnly`), el presupuesto acordado y el umbral de dinero, la lista de términos
  protegidos y las marcas, y que la campaña **no esté en periodo de aprendizaje**. No se amontonan cambios sobre una
  campaña que aún está aprendiendo: como mucho un cambio de puja, objetivo o estrategia por campaña y semana (orientativo,
  lo ajusta Eury); palabras clave, negativas y anuncios no tienen ese límite.
- Después: que el cambio existe en Google y, a las 48 h, que no se han hundido las impresiones ni el gasto de lo que
  funcionaba. El resultado (conversiones, CPA) llega con `ads_outcomes`.
- **Las recomendaciones automáticas de Google** (las que Google aplica solo) se desactivan en las cuentas piloto, para
  que todo cambio pase por la tarjeta.

**Orden de construcción** (de más valor y menos riesgo a más): palabras clave y términos → anuncios y recursos →
pujas y objetivos → presupuestos entre campañas → segmentación → conversiones y estrategia de puja. Cada tipo se
enciende **uno a uno en la cuenta piloto**: tocar cuentas reales de Ads es línea roja, así que Claude avisa a Enric
antes de encender cada tipo.

**Por verificar en M0:** si el nivel de acceso de la API (hoy Explorer, ~2.880 operaciones al día) basta para el volumen.

---

## 9. Medidas

| Medida | Alarma |
|---|---|
| % del trabajo hecho por la IA | Se estanca |
| Horas humanas por cliente (jornada y tiempos, hoy apagados) | No baja |
| Filas corregidas por el piloto | > 10 % en un tipo |
| Fallos de comprobación y deshaceres | Cualquier rotura en web de cliente |
| **Tarjetas trampa no detectadas** por piloto | > 1 de cada 5 |
| Fallos en la segunda verificación | > 20 % en un tipo |
| Tareas sin verificar pasado el plazo | > 10 % de un piloto en una semana |
| «Todo bien» que luego resultó erróneo (muestra de Enric o verificador) | Cualquiera en web de cliente; > 1 de cada 10 en el resto |
| «Algo está mal» + «deshacer» por tipo de trabajo (cuenta contra la IA, no contra el piloto) | > 15 % en un tipo (la IA de ese tipo no está lista) |
| Minutos de piloto por tarea (solo en agregado por tipo, nunca por persona) | No bajan mes a mes |
| Feedback que acabó en una mejora aprobada | Se queda en 0 dos meses seguidos (el bucle no funciona) |
| Discrepancias Enric ↔ piloto en la muestra | > 20 % |
| Horas de Enric | > 5 h/semana dos semanas seguidas |
| Coste de IA por cliente | > 1,5 $/mes de media |
| Resultado de negocio por cliente | Baja dos meses seguidos |

La tasa de aprobación sin cambios **no** se usa para dar autonomía.

---

## 10. Coste de IA

- Con Opus cada semana por cliente serían ~3 $/cliente/mes (80-155 $/mes con 30-52 clientes): choca con el tope duro
  actual (120 $/mes, 8 $/día).
- **Diseño elegido (~1 $/cliente/mes):** replanificación por reglas; Opus solo para la estrategia trimestral y por
  disparador; informe con plantilla + Sonnet; juez solo en estrategia y en lo que sale al cliente; preparar a demanda;
  estrategias escalonadas para no chocar con el tope diario.
- Presupuesto propio del Director dentro del tope global. **Enric aprueba subir el tope** (13 dic): propuesto de 120
  a 150 $/mes; se cambia al construir M3, con su valor diario.

---

## 10b. Riesgos

| Riesgo | Tratamiento |
|---|---|
| Aprobar sin leer | Código comprueba lo comprobable; pregunta escrita; tarjetas trampa; muestra de Enric |
| Datos inventados | Origen obligatorio; «sin comprobar»; juez |
| Estrategias calcadas | Tesis diferencial; comparación entre clientes del sector |
| Romper una web | Primera prueba inocua en rfserveis; copia, deshacer, captura; publicar acotado; interruptor |
| Instrucciones maliciosas en webs o correos | El plan lo fija el sistema; peticiones del cliente a la web, al final y con defensas |
| Claves de muchas webs en nuestra base | Permisos mínimos por web; ampliar por pasos; revocar en la baja |
| Enric cuello de botella | Presupuesto de horas, cohortes, suplente, umbrales |
| Un quinto cerebro | El Director sustituye (interruptor que apaga el estratega en ese cliente) y se construye después de medir el uso actual |
| Proyecto que no llega a producción | Ejecutar en real desde el principio; criterios de salida y de parada por fase |
| El equipo se siente vigilado | Explicar antes qué se mide y para qué (tarjetas trampa incluidas) |

---

## 11. Arranque

**Clientes piloto: CentrosDym y rfserveis** (Enric, 13 dic). **El conector se estrena en la web de rfserveis** (no en
una web propia). Como el conector nunca ha escrito en una web real, la primera prueba es **inocua**: un borrador o una
página sin publicar ni indexar, y su vuelta atrás; después, un cambio de texto visible pequeño. Qué servicios tiene
cada uno (WordPress, SEO, Ads) se comprueba en M0. De punta a punta. Sirven para validar la **mecánica** (que la cadena funciona)
y la carga real; **no** para validar resultados (la ventana de medición por defecto es de 56 días) ni la autonomía
(necesita al menos 30 decisiones por tipo).

---

### 11.1 Resultado de M0 (13 dic 2026, producción en solo lectura)

| | rfserveis.com | centrosdym.com |
|---|---|---|
| Negocio | Escaleras, barandillas y marquesinas de cristal (Sant Boi) | Artes marciales y defensa personal (3 centros) |
| Google Ads | Sí (2 campañas activas, CPL 90 días ~16,9 €) | Sí (1 campaña activa, 12 €/día) |
| Proyecto SEO | Sí: 53 importantes, **20 propuestas sin aprobar** | Sí: 9 importantes, **20 propuestas sin aprobar** |
| Search Console | Acceso | Acceso |
| Web | WordPress + **Divi** + Yoast + **plugin Redirection** | WordPress + **Elementor Pro** + Yoast + **plugin Redirection** |

**Uso real de los cerebros actuales:** el estratega semanal tiene **1 cliente** activo (AlergiaDexus, sin objetivos). Los
3 proyectos SEO (CentrosDym, RFserveis, cm-iberica) acumulan **~20 propuestas cada uno sin aprobar**. Confirma la tesis:
la IA ya propone, pero nadie pilota. La prioridad es la cabina del piloto (tarjeta, «Hazlo», verificación), no otro
cerebro.

**Consecuencias técnicas:**
- Las dos webs tienen el plugin **Redirection**, que tiene API propia: las redirecciones pueden hacerse a través de él
  (con su registro y su deshacer) en vez de con código nuevo en el plugin del conector. Hay que comprobar el permiso que
  pide en M5.
- El conector edita Divi 4 (rfserveis) y Elementor (CentrosDym): cubre las dos webs piloto.
- API de Google Ads: nivel Explorer (~2.880 operaciones al día). Para 2 cuentas piloto basta.
- El plugin del conector lo instala Enric (decisión de §14). Hasta entonces, el carril A espera y el carril B avanza.

## 12. Qué cambia en el código

### 12.1 Orden de unificación (siempre aditivo)
1. **Aprobaciones:** el estratega y el Jefe SEO pasan a la cola central (`ApprovalSource`), como ya lo están Ads y el plan
   SEO. Se unifica quién puede decidir (hoy el estratega se aprueba con `edit` en la web y solo por el dueño en Telegram).
2. **Objetivos de negocio del cliente:** los de Estrategia y el acuerdo de Ads se leen desde un mismo sitio. Los
   «objetivos de agentes» **no** se fusionan: son otra cosa (proyectos propios con topes de gasto).
3. **Horas:** ya son una cascada cliente → proyecto → ciclo; se añade la capacidad del equipo, no se cambia la cascada.
4. **Director de cuenta:** tabla nueva por cliente; da objetivos y límites al plan maestro del Jefe y al plan de Ads; un
   interruptor por cliente apaga el estratega semanal allí. Se mantienen el horizonte largo del Jefe, sus versiones, sus
   cambios por conversación, su revisión y sus casos de examen.

### 12.2 Se añade
Subclase *publicar acotado* y extensión de los aprobadores delegados (con auditoría de seguridad); autorizaciones del
cliente por tipo de cambio; precomprobaciones por código y pregunta escrita en la tarjeta; tarjetas trampa; ampliación
del juez existente; estado «Pendiente de verificar» con lista guiada y los botones de §6.8, en una **tabla nueva de
verificaciones** (lo negativo se copia también a `agt_corrections`); detección del cambio que hizo el piloto; deshacer
solo si falla la comprobación y nadie tocó después; bucle semanal sobre el circuito de correcciones → reglas, y
`evalCase` tipo a tipo para el mecánico (§6.9); las dos escaleras (calidad de la IA y calibración del piloto); puente de `ads_outcomes` a las intervenciones del núcleo; lectura del trimestre; informe
consolidado; lista de baja; ampliación de `ChangeExecutor` y primer ejecutor real; medición de horas.

### 12.3 Se retira (se deja de usar, no se borra)
En los clientes con Director: el estratega semanal con Opus (sus reglas siguen en la replanificación). El botón «Crear
encargo» como acción principal de las tarjetas donde haya ejecutor.

### 12.4 No se toca
Las garantías de G2 en Ads (se amplía, nunca se salta), copias del conector, comunicaciones con aprobación forzada, `lib/auth/`, líneas rojas de `CLAUDE.md`.

---

## 13. Hoja de ruta

Dos carriles en paralelo desde el principio.

| Fase | Carril A · Ejecutar de verdad | Carril B · Dirigir | Sale cuando |
|---|---|---|---|
| **M0 · Acuerdo** (sin código) | — | Enric decide el §14; se explica al equipo; se mide el uso real de los cerebros actuales (cuántos análisis del estratega y planes del Jefe aprobados hay en producción) | Decisiones tomadas y datos de uso |
| **M1 · Primeros pasos** | Prueba del conector en la web de rfserveis (primero inocua); cambios de texto en landings de punta a punta, **decidiendo Enric** | Tarjeta nueva (precomprobación por código + pregunta escrita) sobre las tarjetas actuales; **«Pendiente de verificar» con sus botones y categorías desde la primera ejecución** (sin feedback desde el día 1 no hay datos para la autonomía); escalera por código; minutos por tarea | 20 ejecuciones sin rotura, < 10 % de filas corregidas |
| **M2 · Pilotos** | Subclase *publicar acotado* + aprobadores delegados (auditoría de seguridad); los pilotos aprueban textos dentro de límites; tarjetas trampa | Estratega y Jefe a la cola central; objetivos de negocio unificados | Sin roturas; tarjetas trampa detectadas ≥ 4 de 5; primer ciclo del bucle de mejora (§6.9) con Eury |
| **M3 · Director de cuenta** | Más ejecutores web (meta, imágenes) | Director en los 2 clientes piloto: diagnóstico, estrategia trimestral con juez, límites al Jefe y al plan de Ads; interruptor que apaga el estratega allí | Enric aprueba con ≤ 1 vuelta de cambios; coste ≤ 1,5 $/cliente/mes |
| **M4 · Cerrar el ciclo** | Ads: palabras clave, términos, anuncios y recursos desde la tarjeta (§8.1), uno a uno en la cuenta piloto | `ads_outcomes` al núcleo; lectura del trimestre; informe consolidado; baja de cliente | Un trimestre completo de los pilotos con cierre escrito |
| **M5 · Extender** | Ads: pujas, presupuestos entre campañas, segmentación, conversiones (§8.1); redirecciones (anexo), contenido hasta publicar, ficha de Google, peticiones del cliente → cambios | Estrategia de Ads propuesta por IA | Cada tipo con su criterio |
| **M6 · Escalar** | Más clientes; automático para lo interno ganado con verdad de base | Director en más clientes por cohortes | Medidas del §9 en verde |

**Criterio de parada en cualquier fase:** una rotura en web de cliente sin deshacer limpio, o Enric > 5 h/semana tres
semanas seguidas → se para la extensión y se revisa.

---

## 14. Decisiones de Enric

**Decididas (13 dic 2026)**
- **Actualización, 15 dic.** Eury mantiene el foco en Google Ads. Mayi gestiona artículos, marca personal y vídeo.
  Jesús se ocupa de desarrollo web, landings, Club Pilates y acciones técnicas de SEO.
- **Siempre pasa por Enric** lo sensible, sobre todo presupuesto y dinero (umbral: cambiar el total o superar un 20 %
  lo acordado), la estrategia, lo que sale al cliente mientras no se delegue y lo que no tenga vuelta atrás (§5).
- **Borrar y redirigir no pasan por Enric:** el sistema guarda siempre una copia restaurable antes de borrar (duplicado
  en borrador en WordPress/Elementor) y las redirecciones se pueden quitar (§5).
- **Los pilotos aprueban cambios en webs de clientes** dentro de los límites (*publicar acotado*, con su auditoría de
  seguridad). **No** se pide autorización aparte al cliente: el contrato ya cede la gestión de la web.
- **Clientes piloto:** CentrosDym y rfserveis. El conector se estrena en la web de rfserveis, empezando por una prueba
  inocua (§11).
- **Suplente de Enric:** el agente Jefe de Gabinete con Fable 5.2 (§2.1). Eury no.
- **Presupuesto de IA:** se sube el tope (propuesto 150 $/mes).
- **Ads:** la IA prepara anuncios y recursos para «Hazlo»; se enciende la escritura de negativas, primero en el
  cliente piloto.
- **Si algo se rompe:** deshace el sistema, el piloto lo comprueba y, si hay que dar explicaciones, avisa a Enric, que es
  quien habla con el cliente.
- **Explicar al equipo:** lo hace Enric. El guion queda preparado en `docs/GUION-EQUIPO-PILOTOS.md` por si lo pide.
- **Automático:** solo lo interno; lo que toca al cliente siempre con «Hazlo».
- **Tarjetas trampa** con segunda verificación y aviso a Enric (§6.4-6.5).
- **Mismo sistema en todos los departamentos**, ajustado por tipo de trabajo (§6.7).
- **Botones tras ejecutar:** los cuatro de §6.8.
- **Mejoras de la IA.** Mantener los permisos vigentes. No asignar nuevas funciones de I+D a Eury por defecto.
- **Plugins.** Desde el 14 dic no los actualiza Mayi. Confirmar titular y suplente por cliente.

- **Dos escaleras** separadas, una para la IA y otra para el piloto (§6.9).
- **Titulares y suplentes** por tipo de trabajo, como en §2.1.
- **Estrategia trimestral:** solo interna, no se le enseña al cliente.
- **Plugin del conector:** lo instala Enric en rfserveis y CentrosDym.
- **Plazos:** 24-48 h para verificar; 48 h para que decida Enric antes de que el Gabinete actúe en lo reversible.
- **Google Ads:** la IA hace todo lo que hace un experto, no solo negativas (§8.1).

**Pendiente**
1. **Aprobar el modelo completo** para empezar M0/M1.

---

## 15. Fuentes

Primera investigación: `docs/PLAN-EJECUCION-AGENTES.md` §9. Segunda (13 dic 2026):
- Dell'Acqua et al., «Jagged Technological Frontier»: https://papers.ssrn.com/abstract=4573321
- Brynjolfsson, Li y Raymond, «Generative AI at Work»: https://www.nber.org/papers/w31161
- BCG 2024: https://www.bcg.com/publications/2024/gen-ai-increases-productivity-and-expands-capabilities
- Dratsch et al. (RSNA): https://www.rsna.org/news/2023/may/ai-bias-may-impair-accuracy
- Anthropic, IA y habilidades: https://www.anthropic.com/research/AI-assistance-coding-skills
- Bastani et al.: https://papers.ssrn.com/abstract=4895486
- Lee et al. (Microsoft/CMU): https://www.microsoft.com/en-us/research/?p=1135061
- Bansal et al.: https://arxiv.org/abs/2006.14779 · Vasconcelos et al.: https://arxiv.org/abs/2212.06823
- Segunda opinión a petición: https://arxiv.org/abs/2401.07058 · Abogado del diablo: https://arxiv.org/abs/2403.01791
- Anthropic, «Measuring agent autonomy»: https://www.anthropic.com/research/measuring-agent-autonomy
- McKinsey vía Diginomica: https://diginomica.com/re-inventing-marketing-agentic-ai-mckinsey-method
- Gartner: https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027
- Google Ads: https://support.google.com/google-ads/answer/13775965
- Microsoft, aprender de correcciones: https://learn.microsoft.com/en-us/training/modules/aaai-design-human-in-loop-approval-workflows/4-build-active-learn-human-feedback
- BCG 2023: https://www.bcg.com/publications/2023/how-people-create-and-destroy-value-with-gen-ai
- Deloitte Australia: https://www.theregister.com/2025/10/06/deloitte_ai_report_australia/
- Air Canada: https://www.americanbar.org/groups/business_law/resources/business-law-today/2024-february/bc-tribunal-confirms-companies-remain-liable-information-provided-ai-chatbot/

**No verificado:**
- Cifras de McKinsey.
- No hay estudios de juniors aprobando estrategia de marketing.
- Clientes por persona: solo cifras de proveedores.
- Cuántos clientes están activos (la caché de actividad tiene 52) y cuántos análisis o planes de los cerebros actuales hay aprobados en producción: lo mide M0.

## 16. Auditoría independiente (Fable 5.2, esfuerzo alto, 13 dic)

Veredicto de la v1: **seguir con cambios.** Aplicados los seis imprescindibles:
1. **Orden:** dos carriles, con ejecución real desde M1 y el Director en M3, después de medir el uso de los cerebros actuales.
2. **El Director sustituye:** es una capa por cliente con interruptor que apaga el estratega. Lo que se retira queda escrito y los cambios en la base son solo aditivos.
3. **Escalera coherente con el código:**
   - subclase *publicar acotado* con criterios;
   - extensión de los aprobadores delegados;
   - la autonomía se gana con verdad de base y nunca con la tasa de aprobación (antes contradecía a `trust.ts`).
4. **El código comprueba lo comprobable.** La persona solo responde lo que no está en el sistema, por escrito, y hay tarjetas trampa.
5. **Carga de Enric acotada:** presupuesto de 5 h/semana, cohortes, prórroga de la estrategia anterior, suplente, umbral de dinero y muestra por riesgo.
6. **Coste de unos 1 $/cliente/mes:** reglas y Opus solo por disparador. Vuelven las decisiones caídas: responsabilidad, plugin, parada y baja.

Correcciones de hechos:
- Ads ya mide predicción frente a resultado (`ads_outcomes`).
- El juez de otro modelo ya existe.
- Las tendencias ya llegan al Jefe.
- Las horas son una cascada, no tres fuentes que se pisan.
- Los objetivos de agentes no son objetivos de cliente.
- Las webs de cliente hoy las parchea cualquier administrador desde el panel; solo la vía del agente es exclusiva del dueño.
- Eury es experta en PPC.

Huecos añadidos:
- Peticiones fuera de estrategia.
- Urgencias.
- Renovación y baja.
- Cliente que no responde.
- Cambios hechos fuera de la herramienta.
- Piloto ausente.
- Convivencia con ClickUp.
- Capacidad del equipo.

### 16.1 Segunda auditoría (Fable 5.2, 13 dic): verificación tras ejecutar y bucle de mejora

Veredicto: **seguir con cambios.** Comprobado en el código y aplicado en §6.8-6.9, §7, §9, §12.2 y §14:
1. `agt_corrections` no sirve de almacén (sin piloto, cliente, tipo, categoría ni minutos; descarta los «todo bien»;
   clave única que pisa; interruptor apagado; limpieza a 90 días) → tabla nueva de verificaciones.
2. El mecánico agrupa suspensos del juez y ningún tipo implementa `evalCase` → el bucle parte del circuito
   correcciones → reglas; `evalCase` se presupuesta tipo a tipo.
3. Detectar solo lo que cambió el piloto y deshacer solo si falla la comprobación no existen → se construyen; el deshacer
   de Ads solo cubre negativas.
4. «Sin castigo por informar» era falso con una sola escalera → dos escaleras (calidad de la IA y calibración del piloto).
5. Umbrales de trampas imposibles por tipo → calibración por familia, ventana de 90 días, sin muestra no se sube.
6. `trust.ts` sube por tasa de aprobación → no se aplica a pilotos; manda la escalera nueva.
7. Huecos: trabajo de persona, Ads provisional, suplente, aplicar exige super_admin, carga de Enric → resueltos o
   llevados a decisión.
8. Vigilancia → minutos y enlaces abiertos solo en agregado.
Opcional aplicado: versión simple para M1 (cuatro botones, muestra fija, escaleras cuando haya volumen).
