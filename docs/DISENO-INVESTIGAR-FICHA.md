# Investigar y rellenar la ficha del cliente (diseño, 11 dic 2026)

**Pedido de Enric (11 dic):** al dar de alta un cliente, un botón que haga solo lo que Claude hizo a mano con 27 fichas:
buscar al cliente en Google, su ficha de Google (Business Profile) y su web, y rellenar la ficha (empresa, negocio,
locales, webs y cuentas, redes, datos legales) para que el sistema «performe y analice mejor». «No un agente nuevo, una
habilidad (skill)»: unas instrucciones de cómo y con qué objetivo investigar, que se van perfeccionando.

## Lo aprendido rellenando 27 fichas a mano (11 dic) — es la base de la habilidad

Clientes reales: 19 Club Pilates (franquicias), Athos Lounge Club, CentrosDym, CM-Ibérica, Flippo, Grupo Freedom,
Impulse Nutrición, RF Serveis y Sonido Fundamental.

1. **Identificar bien al cliente es lo primero.** El nombre de la ficha muchas veces es un dominio («freedomwellness.es»,
   «Rfserveis.com») o va junto («SonidoFundamental», «ImpulseNutricionBarcelona»); otros son ambiguos («Flippo»). Orden:
   la web de la ficha → buscar el dominio → buscar el nombre. Se confirma que la ficha de Google enlaza a ese dominio.
2. **Varios locales.** CentrosDym tiene 3 centros; CP Sabadell y Terrassa, 2. Cada ficha de Google es un local; el
   primero, principal.
3. **Negocio solo online** (Flippo): ficha de Google de zona de servicio, sin dirección. Se usa el domicilio social como
   local marcado «sin atención al público» (hace falta el código postal para los festivos de Ads), o se deja sin local.
4. **Datos legales**: en «Aviso legal», «Política de privacidad» o «Términos», o en el pie de la web. A veces no están
   (Athos, Sonido Fundamental), a veces en otro subdominio (Impulse) o con erratas (Flippo: «FURSTATIC» en un sitio y
   «FURTASTIC» en otros dos; vale la que se repite). Nunca se inventa un CIF.
5. **Redes**: los enlaces del pie. La página de Facebook puede llevar un nombre antiguo (Athos: «Rekopa DiscoBar»).
6. **Webs raras**: dos sistemas en un dominio (Impulse: WordPress para la consulta + PrestaShop para la tienda), webs
   por centro en subdominio (vilanova.centrosdym.com), landings en otro dominio (Club Pilates: pilatesclubspain.com).
   La web principal reconoce correos; las secundarias, no.
7. **Contactos**: los correos genéricos (info@, contacto@) no son personas: van a «Notas», no a Contactos (un contacto
   puede recibir informes y avisos).
8. **Solo campos vacíos.** Lo que ya escribió una persona (CM-Ibérica tenía casi todo) no se toca.
9. **Fuente y fecha** en Notas («Datos de su web y Google Maps, 11 dic 2026») y la valoración con fecha en la nota de la
   ficha de Google.
10. **Horario**: el de Google; un restaurante puede tener dos (local y cocina).
11. **Tipo de negocio** de la lista fija de schema.org de la ficha.
12. **Lo que no sale de internet** (estrategia real, objetivos pactados, CPL, contactos) lo pone una persona. La estrategia
    de Ads (campañas, presupuesto) sí se puede leer del módulo de Ads (fase 2).
13. **Falsos avisos vistos de paso:** el revisor de páginas de destino de Ads da por caída una URL con `{ignore}` (parámetro
    de seguimiento) y pide formulario a una tienda online. Se apuntan aparte (no son de este diseño).

## Tres puntos de vista

- **Arquitecto de software.** Reutilizar: el motor de agentes (`runAgent`, con `web_search`/`web_fetch` de Anthropic y
  coste en `ai_jobs`), la capacidad del núcleo `businessSource()` (DataForSEO, datos de la ficha de Google con su `cid`),
  la cola `jobs` del núcleo (el trabajo dura 1-3 min: no cabe en una petición) y la capa de propuestas de la ficha
  (`planClientChange` → vista previa → `applyClientPlan`). Respetar los módulos: la investigación vive en **Agentes** (es
  quien tiene el motor); **Operaciones** (dueño de «Rellenar con IA») solo encola por el nombre del tipo de trabajo y
  convierte el resultado en propuesta. Ninguno importa al otro.
- **Especialista de agencia (SEO/Ads).** El valor está en datos verificables: NAP exacto (nombre, dirección, teléfono),
  categoría y horario de Google, web y dominios, servicios reales de la web, zona, público, propuesta de valor, legal y
  redes. Lo inferido (público, tono) se marca como tal en el texto. Nunca pisar lo escrito por una persona.
- **Seguridad, costes y quien usa la pantalla.** Lo que se lee de internet es dato, no instrucción: la salida es una
  PROPUESTA que una persona aplica (la herramienta ya lo exige: tras leer una web, nada se ejecuta solo). Coste acotado:
  máximo ~10 vueltas, 5 búsquedas y 6 lecturas por llamada (topes del motor) más una consulta a DataForSEO; se registra
  en `ai_jobs` como `agt_ficha_investigar`. Para Enric: un botón, esperar, revisar la lista de cambios, «Aplicar».

## Alternativas

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. No hacer nada (rellenar a mano o con «Rellenar con IA» pegando texto) | 0 | — | ~15-20 min por cliente; la ficha queda a medias |
| B. Botón que llama a la IA en la propia petición (sin cola) | bajo | la petición puede cortarse a los 60-100 s (proxy) y se pierde el trabajo | fiabilidad |
| **C. Trabajo en cola + propuesta revisable en la ficha (elegida)** | medio | el trabajador debe estar en marcha (lo está en producción, `APP_ROLE=worker`) | nada |
| D. Agente nuevo en el organigrama con su chat | alto | más superficie (presupuesto, permisos, Telegram) | Enric pidió «no un agente nuevo» |
| E. Navegador real (como hizo Claude) | alto | dependencia pesada (Chromium), frágil | — |

**La «habilidad»** = un prompt editable en IA → Prompts (`agt_ficha_investigar`): procedimiento, fuentes, qué buscar y
qué no inventar (lo aprendido arriba). Se mejora editándolo, con su historial, sin tocar código. Mientras no se siembre
en la base (migración aditiva), el código usa el texto por defecto.

## Hipótesis y tres preguntas

Hipótesis: con C, una ficha nueva queda al 80-90 % con un clic y una revisión, por ~0,20-0,60 $ por cliente.
1. ¿Cumple el objetivo final (que el sistema trabaje solo, con supervisión)? Sí: la persona solo revisa y aplica; mañana el
   alta automática puede encolarlo sola al crear el cliente.
2. ¿Coste o riesgo oculto a semanas vista? Clientes con homónimos: se mitiga empezando por el dominio y pidiendo a la IA
   que diga la confianza y la fuente de cada dato; la persona ve la propuesta. Coste: un cliente nuevo cada pocos días.
3. ¿Hay algo que ya tenemos y no usamos? Sí, y se usa: `businessSource` (SEO local ya lo usa), `planClientChange`, la
   cola `jobs`, el motor de agentes.

## Cómo funciona (fase 1)

1. Ficha → «Rellenar con IA» → botón nuevo **«Investigar en internet»** (permiso `edit`).
2. Operaciones encola `agentes.investigar_ficha` (clave única por cliente: un solo trabajo abierto a la vez).
3. El trabajador (Agentes): lee la ficha actual (núcleo), consulta DataForSEO por nombre + población si hay
   (herramienta `ficha_google_negocio`), y lanza el motor con `web_search` + `web_fetch` + esa herramienta y la habilidad.
   Devuelve un JSON con las claves de siempre (`AgentClientInput`) y lo guarda en el resultado del trabajo.
4. La ficha consulta el estado cada pocos segundos; al terminar, Operaciones pasa el JSON por `planClientChange`,
   **quitando los textos que ya tienen valor** (solo vacíos), y enseña la vista previa de siempre → «Aplicar».

Fase 2 (después): datos de Ads del cliente (campañas, presupuesto, CPL) por una capacidad del núcleo; encolarlo solo al
crear un cliente; examen del prompt con 3-4 casos reales.

## Lote: completar fichas en bloque (16 dic 2026, FICHAS-A, riesgo alto)

**Pedido.** Completar en bloque las fichas incompletas, no solo con el historial de ClickUp: web oficial y ficha de Google.
Solo huecos con evidencia e identidad fiable; nunca sobrescribir ni usar coincidencias ambiguas. Distinguir lo que el
cliente contrata a la agencia (fuente interna) de lo que vende. Control del lote por un administrador, seguimiento y
límites, sin gasto al abrir la pantalla.

**Tres puntos de vista.**
- *Arquitectura:* reutilizar la investigación de siempre (`agt.ficha_investigar`), `businessSource`, la cola `jobs`,
  `onlyEmpty`, `planClientChange`/`applyClientPlan` y `claimResearch`. Operaciones coordina por el nombre del trabajo (no
  importa Agentes). Sin tablas: el estado del lote vive en `jobs` y la cancelación en `ops_settings`.
- *Agencia (SEO/Ads):* lo peor es un dato bueno en la ficha equivocada (homónimos, franquicias, directorios). La identidad
  la deciden fuentes que no son la IA: la web que ya tenía la ficha o la ficha de Google tal como la devolvió DataForSEO
  (anotada por el código). Los servicios contratados salen de Operaciones y nunca de la web.
- *Seguridad y costes:* todo lo leído es dato; URLs solo públicas y sin credenciales (el rastreador las leerá después);
  una investigación a la vez, tope de fichas y de gasto por lote más el tope duro de IA; acciones de administración.

**Alternativas.**

| Alternativa | Coste | Riesgo | Qué se pierde |
|---|---|---|---|
| A. No hacer nada (botón por ficha) | 0 | — | 15-20 min por ficha entre clic, espera y revisión |
| B. Encolar todas a la vez y que una persona revise cada vista previa | igual | gasto en ráfaga; 20 revisiones | la automatización |
| **C. Cadena coordinadora: una a una, rellena sola lo comprobado y deja lo dudoso para revisar (elegida)** | ~0,60 $/ficha | identidad mal comprobada (mitigado con dos fuentes que no son la IA) | nada |
| D. Tabla nueva de lotes | igual que C | migración (el encargo pide evitarlas) | — |
| E. Leer las webs con nuestro propio rastreador | menor IA | SSRF y otro código que mantener; no da la ficha de Google | — |

**Hipótesis y tres preguntas.** Con C, la mayoría de fichas activas con web conocida o ficha de Google propia se completan
sin intervención; el resto queda como hoy (revisión en la ficha).
1. *¿Objetivo final?* Sí: el sistema trabaja solo con supervisión, y lo dudoso vuelve a la persona.
2. *¿Coste o riesgo oculto?* Una ficha de Google mal enlazada por el propio negocio confirmaría la identidad equivocada:
   se exige además que la IA la confirme, que se llame como el cliente y que no haya otra ficha homónima con otra web.
   La ventana entre releer la ficha y guardar se cerró en el intento 2 (abajo): escritura condicional en el núcleo.
3. *¿Algo que ya tenemos y no usamos?* Sí y se usa: `claimResearch` evita aplicar dos veces; `latestResearch` evita pagar
   dos veces; la vista previa de la ficha sirve de «revisar».

**No verificado:** el coste real por ficha (estimación 0,20-0,60 $); que la IA entregue `identidad` y `procedencia` con un
prompt de la base que no las pida (van en código, `EVIDENCE_RULES`, también en la investigación manual). La auditoría
independiente con otro modelo y el revisor de código quedan para Codex (este encargo no permite lanzar subagentes ni
ejecutar comandos).

### Intento 2 (revisión de Codex): reglas vigentes
- **Escritura:** núcleo `fillClientGaps(tx)` (bloquea ficha, locales y webs; relee cada hueco; nunca cambia la principal
  ni reconoce correos; todo o nada). El lote lo llama en una transacción con el candado del lote y la investigación
  bloqueada; el estado se anota una sola vez. `saveLocation`/`saveAsset` toman el mismo candado de fila.
- **Cancelar** comparte el candado (`pg_advisory_xact_lock`) con pasar a la ficha y encolar: después no se escribe ni se
  encola nada (`enqueueJob` acepta la transacción de quien llama).
- **Procedencia:** web = página que `web_fetch` leyó con éxito (anotada por el motor en `leidas`); Google = enlace oficial
  de Maps (https, hosts exactos, ruta de Maps, un único `cid` comprobado). Nombres por palabras enteras.
- **Sin web:** la ficha de Google vale si casa con un dato previo (mismo `cid` o teléfono + nombre); solo entran sus
  datos observados (categoría, dirección, teléfono, enlace).
- **Solo descriptivo:** notas, objetivos, datos fiscales, tono, propuesta de valor y alias nunca se guardan solos.
- **ClickUp en el lote:** servicios internos propuestos por el historial (opcional al preparar; fiables con 3+ tareas;
  responsable solo con mayoría clara), añadidos en bloque con confirmación y revalidación del servidor.
- **Presupuesto estimado** (no tope duro) y reintento confirmado con número y estimación.
Detalle y pruebas: `docs/sessions/2026-12-16-23-fichas-a-buscador-lote.md#intento-2-correcciones-de-la-revisión`.
