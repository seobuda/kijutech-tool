// Mapa Visual del módulo Google Ads (nivel 3): cómo se conecta con la MCC, qué se descarga, cada cuánto, dónde se guarda y
// cómo sabe la herramienta si está ciega (MED-00). Se registra en lib/architecture-map/registry.ts (detailMapId «ads»).
// Diseño: docs/ads/DISENO-TECNICO-ADS.md v3 (paso 3 en §13). Todo es lectura de Google Ads.
import type { ProcessStep } from '@/lib/ai/clustering/pipeline';

export const ADS_PROCESS_MAP: ProcessStep[] = [
  {
    id: 'ads-conexion',
    lane: 'Conectar',
    name: 'Conexión con la MCC (solo lectura)',
    description:
      'Cuenta de servicio de Google Cloud añadida a la MCC con acceso de lectura (lo hace Enric). Su clave JSON se pega en Google Ads → Ajustes y se guarda cifrada; la pantalla solo ve «guardada» y el correo enmascarado. «Probar conexión» lista las cuentas que ve la MCC y enseña el error literal de Google si falla. Con «SIM», modo simulado: 6 cuentas inventadas, sin salir a internet.',
    status: 'built',
    file: 'lib/ads/client.ts',
    when: 'Al guardar la credencial y en cada consulta de la descarga.',
    ai: 'Nada.',
    code: 'JWT RS256 firmado con node:crypto (sin dependencias) → token de 1 h en memoria. Cabeceras login-customer-id (la MCC) y developer-token si está guardado. Único archivo con la dirección de la API (barrera en las pruebas). Cada consulta suma una operación al día del Pacífico; al llegar al tope propio no se pide más hasta el día siguiente. «RESOURCE_EXHAUSTED» (cupo del día) no se reintenta; «RESOURCE_TEMPORARILY_EXHAUSTED», 429 y 5xx sí. No existe ninguna función que cambie una cuenta.',
    tables: ['ads_settings', 'ads_api_usage']
  },
  {
    id: 'ads-descubrir',
    lane: 'Descargar',
    name: 'Cuentas de la MCC y vínculo con la ficha',
    description:
      'Trabajo «ads.descubrir»: lista las cuentas finales bajo la MCC (sin sub-MCC ni cuentas de prueba; las canceladas se guardan sin seguir) y vincula cada una con el cliente cuya ficha tiene esa cuenta en «Webs y cuentas → Google Ads». Si dos fichas reclaman la misma cuenta, no se vincula y se avisa en Ajustes. Da de alta o apaga los procesos de cada cuenta y encola el histórico de las nuevas.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 24 h por la cola de trabajos, y al pulsar «Descargar ahora».',
    ai: 'Nada.',
    code: 'El id se normaliza a 10 dígitos al comparar. El vínculo «desde la ficha» se recalcula cada vez; el manual se respeta. Las cuentas simuladas nunca se vinculan a clientes. El nivel A/B/C es del cliente (ads_clients), no de la cuenta.',
    tables: ['ads_accounts', 'ads_clients', 'ads_sync_state', 'client_assets']
  },
  {
    id: 'ads-estructura',
    lane: 'Descargar',
    name: 'Estructura, configuración, políticas y URL',
    description:
      'Trabajo «ads.estructura»: cuenta (estado, moneda, zona, autoetiquetado), campañas con su estrategia y objetivo (también el de las estrategias de cartera), presupuestos (los compartidos una sola vez), programación de anuncios, acciones de conversión, anuncios aprobados y rechazados por grupo, palabras rechazadas y URL de destino con gasto de 7 días (por anuncio y las que elige Google). Cada cambio de configuración queda como versión con fecha.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 24 h por cuenta, y en cuanto el historial de cambios ve un cambio de estructura.',
    ai: 'Nada.',
    code: 'Unas 10 operaciones por cuenta. Versiones por huella (si no cambia, no se guarda otra). Las políticas guardan la peor foto del día (un rechazo de 10:00 a 15:00 no se pierde).',
    tables: ['ads_campaigns', 'ads_budgets', 'ads_conversion_actions', 'ads_config_versions', 'ads_ad_group_policy_daily', 'ads_landing_urls']
  },
  {
    id: 'ads-metricas',
    lane: 'Descargar',
    name: 'Métricas, conversiones y cobertura (cero frente a «sin dato»)',
    description:
      'Trabajo «ads.sincronizar»: los últimos 10 días por campaña (Google corrige días recientes) y por acción de conversión (por fecha de clic y por fecha de conversión), una consulta de control con el total de la cuenta y la foto de estado del día. Un día queda «completo» solo si ya cerró en la zona de la cuenta (más 3 h) y el total de la cuenta cuadra con la suma de campañas: solo entonces una campaña sin fila cuenta como 0.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 6 h por cuenta y a las 06:30 de Madrid (tarea del planificador «google ads»).',
    ai: 'Nada.',
    code: '4 operaciones por cuenta. Las campañas eliminadas que salen en las métricas se dan de alta (el histórico no pierde nada). Las acciones de la MCC se guardan por su nombre de recurso. La foto de estado guarda la peor del día.',
    tables: ['ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_campaign_status_daily']
  },
  {
    id: 'ads-historico',
    lane: 'Descargar',
    name: 'Histórico (hasta 37 meses)',
    description: 'Trabajo «ads.historico»: las mismas tres consultas hacia atrás por tramos de 90 días hasta el límite de meses de Ajustes. La línea base existe desde el primer día.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Una vez por cuenta nueva; cada trabajo baja tramos durante 4 minutos y deja encolada la continuación.',
    ai: 'Nada.',
    code: 'No se para en un tramo vacío (un cliente de temporada puede tener meses parados). El cursor va en ads_sync_state.',
    tables: ['ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_sync_state']
  },
  {
    id: 'ads-cambios',
    lane: 'Descargar',
    name: 'Historial de cambios con su autor',
    description:
      'Trabajo «ads.cambios»: el historial de cambios de Google Ads (guarda solo 30 días, por eso se copia) con quién lo hizo, clasificado en agencia, cliente, Google o herramienta según los dominios y correos de la agencia de Ajustes.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 6 h por cuenta.',
    ai: 'Nada.',
    code: 'Desde el cursor menos 1 día de solape, ordenado y con LIMIT 10.000 (si llega al límite, sigue desde la última hora). La hora llega en la zona de la cuenta sin desfase: se convierte y se guarda también el texto original. Clave única por evento. Si la fuente se atrasa más de 7 días, Salud lo marca crítico.',
    tables: ['ads_change_events']
  },
  {
    id: 'ads-latido',
    lane: 'Descargar',
    name: 'Latido horario',
    description: 'Trabajo «ads.latido»: impresiones, clics y gasto de hoy por hora y campaña. Es lo que permitirá avisar de una campaña parada o desbocada en horas y no al día siguiente (paso 2).',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada hora por cuenta, de 07:00 a 23:00 de la zona de la cuenta.',
    ai: 'Nada.',
    code: '1 operación por cuenta y hora. Se guardan 60 días.',
    tables: ['ads_hourly_campaign']
  },
  {
    id: 'ads-salud',
    lane: 'Vigilar',
    name: 'Salud de nuestras fuentes (MED-00)',
    description:
      'Saber cuándo el vigilante está ciego. Cada fuente de cada cuenta tiene su frescura esperada; la cabecera de Google Ads dice «comprobadas X de Y cuentas» y en Salud del sistema sale lo caído, el cupo, la edad de la clave y la retirada de la versión de la API.',
    status: 'built',
    file: 'lib/ads/health.ts',
    when: 'Al abrir Google Ads y en cada revisión de Salud del sistema.',
    ai: 'Nada.',
    code: 'Sana si el último dato bueno tiene menos del doble de su frescura (latido y páginas 1 h en horario de servicio, métricas y cambios 6 h, estructura 24 h); caída con 3 fallos seguidos. Las reglas del paso 2 preguntan aquí antes de afirmar y, si no está sana o falta un día de su ventana, dicen «no comprobado». Los fallos de Google ya no van al registro de errores: los avisa el hallazgo 15 (los errores internos, sí).',
    tables: ['ads_sync_state', 'ads_daily_coverage', 'ads_api_usage']
  },
  {
    id: 'ads-landing',
    lane: 'Vigilar',
    name: 'Páginas de destino con gasto',
    description:
      'Trabajo «ads.landing»: pide cada URL de destino con gasto en 7 días (las 20 que más gastan) con el rastreador seguro del núcleo, como un visitante. Caída = DNS, TLS, conexión, 404, 410 o 5xx; 403/429 = «no comprobable» (cortafuegos ante un bot). Las cuentas simuladas nunca salen a internet.',
    status: 'built',
    file: 'lib/ads/landing.ts',
    when: 'Cada hora por cuenta, de 07:00 a 23:00 de la zona de la cuenta; al terminar encola la evaluación.',
    ai: 'Nada.',
    code: 'Un fallo suelto no avisa: hacen falta dos seguidos con al menos 10 minutos entre ellos (un fallo a menos de 10 min del anterior no suma). Solo lectura (GET, sin seguir redirecciones, solo direcciones públicas).',
    tables: ['ads_landing_urls', 'ads_sync_state']
  },
  {
    id: 'ads-reglas',
    lane: 'Vigilar',
    name: 'Reglas de los hallazgos (lista cerrada)',
    description:
      'Cálculos puros, uno por hallazgo de la lista cerrada: «cuenta_no_sirve» (1: estado o 0 impresiones en 3 horas de servicio), «rechazo_con_gasto» (2: grupo sin anuncio aprobado o palabras rechazadas en campaña con gasto de 14 días), «landing_caida» (3), «campana_parada_desbocada» (4: parada por horas o ayer −70 %, desbocada frente a lo típico y a su presupuesto), «pausado_aportaba» (6: pausada que daba > 10 % de los leads, con quién la pausó), «ritmo_gasto» (8: proyección del mes ±10 % y presupuesto agotado antes de las 14:00), «cambio_ajeno» (11: del cliente o de Google en algo con gasto), «medicion_rota» (12: binomial negativa por acción primaria) y «fuente_sin_datos» (15: MED-00).',
    status: 'built',
    file: 'lib/ads/finding-rules.ts',
    when: 'Dentro de cada evaluación.',
    ai: 'Nada (son cálculos).',
    code: 'Cada regla declara fuentes y ventana de días: si una fuente no está sana o falta un día completo, dice «no comprobado» y no afirma nada. Un día cubierto sin fila es 0; uno sin cubrir, «sin dato». Nunca acusa fuera de la programación de anuncios. Medición: μ = clics × tasa de las 8 semanas previas por fecha de conversión, P(0) = (k/(k+μ))^k con k estimada de la cuenta, α = 0,1 %, solo con ≥ 30 conversiones y clics en su banda; si no, «sin datos para afirmar». Ritmo sin acuerdo: solo avisa de pasarse (la suma de presupuestos es un techo). Umbrales editables en Ajustes.',
    tables: ['ads_settings']
  },
  {
    id: 'ads-evaluar',
    lane: 'Vigilar',
    name: 'Evaluación y ciclo de vida de los hallazgos',
    description:
      'Trabajo «ads.evaluar» por cuenta: foto de lo descargado, salud de sus fuentes y reglas. Las horarias (1, 2, 3, 4 y 15) en cada evaluación; las diarias (6, 8, 11 y 12) solo cuando sus fuentes traen datos nuevos (métricas o cambios: cada 6 h y a las 06:30), al cambiar de día o si la última vez no se pudieron comprobar. Guarda el resultado de cada regla (la cabecera de Hoy cuenta los «no comprobado») y los hallazgos.',
    status: 'built',
    file: 'lib/ads/findings.ts',
    when: 'Al terminar cada descarga de métricas, latido o páginas (encolada, una abierta por cuenta); «Evaluar ahora» en Ajustes. La MCC entera (hallazgo 15 de agencia), cada hora desde el planificador «google ads».',
    ai: 'Nada.',
    code: 'Una causa = un hallazgo vivo (índice único); cada aparición nueva es un episodio. Precedencia 15 > 1 > 4 > 3 > 2 > 12 > 8/6/11: lo inferior sobre la misma cuenta o campaña queda como evidencia del superior. Solo se resuelve si la regla se evaluó con fuentes sanas y ya no lo ve; con «no comprobado» queda «sin comprobar desde…». Un descarte vigente no reabre la causa; un silencio vencido vuelve como «vencido». Las cuentas simuladas se evalúan (para Hoy) pero nunca avisan.',
    tables: ['ads_findings', 'ads_rule_runs', 'ads_goals']
  },
  {
    id: 'ads-avisos',
    lane: 'Avisar',
    name: 'Avisos (modo sombra por defecto)',
    description:
      'Tarea del planificador «ads avisos»: con los avisos apagados (modo sombra, por defecto) no envía nada. Encendidos en Ajustes, manda las interrupciones abiertas no avisadas por la cola de avisos del núcleo (al dueño), solo en horario laboral, con un tope de interrupciones al día (las demás, juntas en un mensaje), y un parte de la mañana con 5 decisiones + 3 «para que lo sepas» y «N más por debajo del corte».',
    status: 'built',
    file: 'lib/ads/alerts.ts',
    when: 'Cada 30 s (solo el proceso líder); solo actúa en el horario y los días de Ajustes (hora de Madrid).',
    ai: 'Nada.',
    code: 'Solo telegramOutbound().notifyOwner (nunca Telegram directo); clave con el episodio (ads:<tipo>:<causa>:<inicio>), estado «encolado». «Nuestra fuente sin datos» con el bot de Sistema y fuera del tope del gestor. Nunca en modo simulado. Un hallazgo abierto no se reenvía. Pendiente: avisar a Eury necesita notifyMember en el núcleo (decisión de Enric) y descontar los festivos de la agencia.',
    tables: ['ads_findings', 'ads_settings']
  },
  {
    id: 'ads-decisiones',
    lane: 'Decidir',
    name: 'Respuestas, revisiones y objetivo provisional',
    description:
      'Las ocho respuestas del gestor a un hallazgo (hecho, lo hago yo, esperando al cliente con fecha, el cliente lo quiere así con motivo, ya lo sabía, no es un problema con motivo, posponer 1/7/28 días como mucho 2 veces, encargar), «Marcar revisada» con nota de una línea (próxima según el nivel: A 7, B 14, C 30 días) y «Fijar objetivo provisional» (coste / conversiones primarias de los 90 días previos sin los 7 últimos; mínimo 15; congelado; nunca en nivel A).',
    status: 'built',
    file: 'lib/ads/decisions.ts',
    when: 'Al pulsar los botones de Hoy y del expediente de la cuenta.',
    ai: 'Nada.',
    code: 'Las respuestas ajustan presentación y silencios, nunca la detección ni los umbrales (investigación 7.4). «Encargar» crea el encargo por la fuente de trabajo del núcleo si la cuenta tiene cliente. Permisos: responder, revisar y fijar objetivo con «edit»; avisos, umbrales y «Evaluar ahora» con «admin». Nada escribe en Google Ads.',
    tables: ['ads_finding_responses', 'ads_account_reviews', 'ads_goals', 'ads_clients']
  },
  {
    id: 'ads-auditoria-datos',
    lane: 'Descargar',
    name: 'Datos de la auditoría de higiene (consultas aisladas)',
    description:
      'Trabajo «ads.auditar» (paso 3), primera parte: pide aparte lo que necesitan los controles de higiene, en grupos con su propio error: configuración de red, zona y DSA de cada campaña, AI Max y automatización de recursos, fechas de migración de Google, tipos de grupo y de anuncio, suscripciones de recomendaciones, exclusiones de la cuenta, recursos de llamada (diarios); reparto por redes, ubicación del usuario, zonas segmentadas con sus nombres, términos de búsqueda (los 1.000 de más gasto) y recomendaciones con el nivel de optimización (semanales). Si un campo no existe en la v26, solo sus controles quedan «sin comprobar» con el error literal de Google; la estructura diaria y las interrupciones no se tocan.',
    status: 'built',
    file: 'lib/ads/audit-queries.ts',
    when: 'Cada 24 h por cuenta (cada grupo cuando le toca por edad: 1 o 7 días), al terminar el histórico de una cuenta nueva y con «Pasar la auditoría ahora».',
    ai: 'Nada.',
    code: 'Unas 14 operaciones la primera vez y ~7 al día después (≈ 200 al día con 25 cuentas). El cupo agotado para sin contarlo como fallo. Solo lectura (consultas GAQL). Campos marcados «no verificados» en el diseño §13.9. En simulado, un caso de cada control y una ficha simulada por cuenta.',
    tables: ['ads_audit_data']
  },
  {
    id: 'ads-auditoria',
    lane: 'Vigilar',
    name: 'Auditoría de higiene de entrada y vigilancia (EST-07, EST-06)',
    description:
      'Trabajo «ads.auditar», segunda parte: 18 controles puros por tandas (0 propiedad, accesos y línea base congelada de 90 días; 1 conversiones, lo que caduca en febrero de 2027, AI Max y textos automáticos; 2 socios de búsqueda, Display en Búsqueda, «presencia o interés», exclusiones de contenido, zona real, lugares fuera de zona en los términos, marca y competencia, redes de PMax y páginas elegidas por Google; 3 recomendaciones que se aplican solas, recomendaciones cribadas y recurso de llamada), cada uno bien / mal / no comprobado con su evidencia, qué hacer a mano y el gasto expuesto. La primera vez crea la auditoría de entrada con su fecha; después, vigilancia diaria: mal → bien = corregido, bien → mal = reapareció, con el cambio del cliente o de Google que lo explica (va como evidencia del hallazgo 11 «cambio_ajeno»). No crea hallazgos visibles: la lista cerrada de 15 no crece.',
    status: 'built',
    file: 'lib/ads/audit.ts',
    when: 'Con los datos de la auditoría (arriba). «Repetir la auditoría» crea otra y deja la anterior como sustituida.',
    ai: 'Nada (son reglas y una prueba de Poisson para el CPL antes y después de AI Max).',
    code: 'Reglas en lib/ads/audit-rules.ts con umbrales editables en Ajustes (socios avalados con 3 conversiones y CPL ≤ 1,2 ×; fuera de zona 10 %; marca 10 %; PMax un tercio; páginas 20 %; AI Max 1,3 ×; frescura de la ficha 6 meses). Un «mal» que depende de un dato de la ficha sin confirmar o viejo (NEG-07) queda «confirmar con el responsable» y no entra en los 3 del guion. Las R2/R3 en «mal» llevan predicción previa (hipótesis, métrica, efecto esperado con intervalo, 28 días y vuelta atrás; APR-01), que se aprueba al responder «hecho». «No comprobado» no corrige ni acusa. Lista de lugares provisional (lib/ads/places-es.ts).',
    tables: ['ads_audits', 'ads_audit_items', 'ads_audit_data', 'ads_client_facts', 'clients', 'client_locations', 'client_competitors']
  },
  {
    id: 'ads-auditoria-revision',
    lane: 'Decidir',
    name: 'Paso 4 del guion: «¿dónde se va el dinero sin resultado?»',
    description:
      'En la cuenta, los 3 primeros controles en «mal» (primero lo que reapareció, luego por tanda y gasto) con su evidencia, qué hacer y la predicción; la auditoría completa por tandas (también lo que está bien y lo no comprobado); los datos de la ficha que usa con su fecha y «Confirmar»; «Marcar auditoría leída», «Repetir» y «Copiar informe» (INF-05, por tandas con el gasto expuesto; no se envía a nadie). Respuestas: hecho, el cliente lo quiere así y no aplica (con motivo: no-acción registrada) y más tarde. En Cartera, columna «Auditoría»: pendiente (sin auditar o por leer) / hecha, y «reapareció».',
    status: 'built',
    file: 'lib/ads/audit-views.ts',
    when: 'Al abrir la cuenta y al pulsar los botones.',
    ai: 'Nada.',
    code: 'Permiso «edit» para responder, confirmar, marcar leída y pasar la auditoría; «view» para verla. Nada escribe en Google Ads: «qué hacer» es texto para aplicarlo a mano. Las cuentas simuladas tienen ficha simulada (no se confirma).',
    tables: ['ads_audits', 'ads_audit_items', 'ads_client_facts']
  },
  {
    id: 'ads-terminos-datos',
    lane: 'Descargar',
    name: 'Términos de búsqueda (lote de términos, paso 4)',
    description:
      'Trabajo «ads.terminos», primera parte: términos de búsqueda por día (90 días la primera vez; después desde 3 días antes del último dato, porque Google corrige días recientes), los de Performance Max y el origen del emparejamiento (palabra clave, AI Max, amplia) en consultas aisladas, y las palabras clave positivas activas para no proponer negativas que las bloqueen. Normaliza cada término (sin tildes, conservando la ñ) y estima el gasto oculto por privacidad (coste de la campaña menos el de sus términos visibles, solo en días completos). Se guardan 400 días.',
    status: 'built',
    file: 'lib/ads/term-queries.ts',
    when: 'Cada 24 h por cuenta, y con «Descargar términos ahora» en la pantalla del lote.',
    ai: 'Nada.',
    code: '~2 operaciones al día por cuenta más 1 a la semana (≈ 55 al día con 25 cuentas). El cupo agotado para sin contar fallo. Si Google rechaza los campos sin verificar (origen, PMax), solo esa parte queda sin datos con su error literal. Necesita acceso Basic en la práctica.',
    tables: ['ads_term_daily', 'ads_term_accounts', 'ads_audit_data']
  },
  {
    id: 'ads-terminos-lote',
    lane: 'Vigilar',
    name: 'Lote de términos: cascada, estadística, juez y hallazgos 9 y 10',
    description:
      'Trabajo «ads.terminos», segunda parte. Cascada (TER-01): fuera lo que ya es palabra clave o Google excluye; protección DURA (marca, lista «protegidos», ≥ 2 conversiones con CPA dentro del objetivo) que nada puede tocar; reglas de intención (fuera de zona, empleo o curso, gratis, lo que no ofrece, solo información, competidor; una palabra que está en los servicios no cuenta); protección BLANDA (contiene un servicio o se parece mucho) que solo evita el juez y la negativa estadística; juez pequeño en la zona gris; regla estadística 5.3 (negativa exacta con revisión a 6 meses o «vigilar»), activada en cada cuenta solo si su simulación previa cabe en el tope del 10 % de términos buenos negativizados. Propuestas por motivo con conflictos (TER-06: nunca bloquear un protegido, un término con conversiones ni una palabra clave activa), fragmentos sin resultado (TER-03, R2) y negativas a revisar (TER-12). Hallazgo 9 «termino_come_gasto» (un término nuevo se lleva ≥ 20 % del gasto del día sin convertir) y hallazgo 10 «lote_terminos» (mientras el lote tiene propuestas por decidir; canal «lote»). Cierre automático: una negativa que aparece en el historial de cambios queda «aplicada» (también tras «ads.cambios»).',
    status: 'built',
    file: 'lib/ads/terms.ts',
    when: 'Tras cada descarga de términos; el lote, cuando toca por el nivel del cliente (A y B cada 7 días, C cada 14) o con «Crear / Rehacer el lote».',
    ai: 'Embeddings (capa de lib/ai) solo para no preguntar al juez lo claramente relacionado, con un umbral relativo a la cuenta; juez Haiku 5.5 (prompt «ads_juez_terminos») solo para términos sin conversiones, sin protección y con gasto mínimo, por lotes de 25, con caché por término y huella de la ficha, confianza mínima 0,85 y sus propuestas en un grupo propio («según el juez»), siempre en exacta. Solo trabaja con el examen aprobado y sin críticas falladas, y bajo el tope mensual de IA de Ads (todo ai_jobs «ads_…»). En simulado, juez y similitud simulados: cero gasto. La IA nunca decide sola: el lote lo aprueba una persona.',
    code: 'Reglas puras en lib/ads/term-rules.ts y estadística en lib/ads/term-stats.ts (mismas cifras que calc_v3.py). Con la medición rota (hallazgo 12) no hay propuestas del juez ni de la estadística. Umbrales editables en Ajustes (gasto mínimo y confianza del juez, tope por lote, 20 % del día, fragmentos, suelo de similitud).',
    tables: ['ads_terms', 'ads_term_judgments', 'ads_term_batches', 'ads_term_proposals', 'ads_term_rules', 'ads_findings', 'ads_rule_runs'],
    prompts: ['ads_juez_terminos']
  },
  {
    id: 'ads-terminos-pantalla',
    lane: 'Decidir',
    name: 'Pantalla «Lote de términos»',
    description:
      'Por cuenta (botón «Lote de términos» en la cuenta y banda «Lotes de términos» en Hoy): estado del lote (gasto revisado, gasto oculto por privacidad, simulación previa, juez y embeddings, medición), grupos por motivo con recuento y gasto, «Aprobar el grupo», sacar excepciones con motivo (el juez lo verá como criterio y no se vuelve a proponer en 90 días), dudosos / vigilar / protegidos con «Proteger», listas «no ofrece» y «protegidos», y la salida lista para pegar ([exacta] y "frase" por campaña), el CSV para Google Ads Editor y el enlace a Google Ads. Nada escribe en Google Ads: aplicar con un clic es la decisión 9 de Enric.',
    status: 'built',
    file: 'lib/ads/term-views.ts',
    when: 'Al abrirla y al pulsar los botones.',
    ai: 'Nada (enseña lo que decidió el juez y por qué).',
    code: 'Ver con «view»; aprobar, sacar, listas y crear el lote con «edit». Lo aprobado sigue en el lote siguiente hasta que aparece en el historial.',
    tables: ['ads_term_batches', 'ads_term_proposals', 'ads_term_rules', 'ads_term_accounts']
  },
  // --- Paso 10 y paso final: planificación y aprendizaje (29 nov 2026; diseño «Paso planificacion») -------------------
  {
    id: 'ads-planificacion-datos',
    lane: 'Descargar',
    name: 'Datos de planificación (consultas aisladas) y fuentes del núcleo',
    description:
      'Trabajo «ads.planificar», primera parte. Cada grupo se pide aparte y con su error (si un campo no existe en la v26, solo ese grupo queda «sin comprobar»): simulaciones de presupuesto de Google (se guardan cada día: Google solo las enseña unos días), nivel de calidad con sus tres componentes (foto diaria: Google solo da el de hoy), palabras clave de 90 días, anuncios adaptables, rendimiento y cobertura de recursos, audiencias, dispositivo y hora, zonas por ciudad, páginas de destino y topes de puja. Del núcleo: sesiones de pago de Analytics y consultas de Search Console (registerMetricSource), velocidad (speedSource) y el texto de las páginas con gasto (rastreador). Con eso, la sintonía término → anuncio → página con embeddings, una vez por semana.',
    status: 'built',
    file: 'lib/ads/plan.ts',
    when: 'Cada 24 h por cuenta (simulaciones y nivel de calidad a diario; el resto, semanal) y con «Rehacer» o «Refrescar textos y sintonía».',
    ai: 'Embeddings (capa de lib/ai, función «ads_sintonia_embeddings») solo para la sintonía: similitud, no razonamiento. Dentro del tope mensual de IA de Ads. En simulado, trigramas: cero gasto.',
    code: 'Unas 2 operaciones al día por cuenta más ~12 a la semana (≈ 90 al día con 25 cuentas). Consultas en lib/ads/plan-queries.ts, simulado en lib/ads/sim-plan.ts. Nada escribe en Google Ads.',
    tables: ['ads_plan_data', 'ads_quality_daily', 'ads_simulation_daily', 'ads_plan_accounts', 'client_assets']
  },
  {
    id: 'ads-planificacion-revision',
    lane: 'Vigilar',
    name: 'Revisión de planificación: escenarios, semáforo y propuestas R2 con predicción',
    description:
      'Trabajo «ads.planificar», segunda parte, con la cadencia del nivel del cliente (A cada 7 días, B 14, C 30). Semáforo de escalado de tres luces (medición, calidad del lead, capacidad; ESC-03, NEG-02); escenarios −20 %, igual y +20 % con rango y coste del lead ADICIONAL frente al CPL máximo (PLAN-02, curva de los simuladores o del histórico; sin curva, no se inventa); reducción honesta (PLAN-03); escalar solo con las tres luces en verde (ESC-04); cuota perdida por presupuesto (CUO-02), reparto por retorno marginal (PUJ-05), estrategia y volumen (PUJ-02), objetivo irreal (PUJ-04), «manos quietas» (PUJ-06), horario y dispositivo (PUJ-07), exclusión de datos (PUJ-08), CPC y topes (PUJ-10), marca (PUJ-11, CUO-06); nivel de calidad (LAN-01), sintonía (LAN-02), velocidad (LAN-03), landing sin resultado (LAN-05), embudo (LAN-07), clics sin sesión (PRO-10), anuncios (ANU-01, 02, 04, 06, 07), palabras (TER-07), lo que Google esconde (TER-09), términos nuevos (TER-10), deriva lenta (PRO-04), estructura y audiencias (EST-03, 05, 09), canibalización y redes (GOO-02, 05), puente con el SEO (ESC-01, 02), estacionalidad propia (ESC-05), zonas y servicios (ESC-06), expansión (PLAN-04), venta adicional (AGE-03), descomposición del KPI (DIA-02) y benchmark (APR-04, 05). Todo entra en el guion de revisión de cuenta: la lista de 15 hallazgos no crece.',
    status: 'built',
    file: 'lib/ads/plan-rules.ts',
    when: 'Cuando toca por el nivel del cliente o con «Hacer la revisión ahora» / «Rehacer».',
    ai: 'Ninguna: las cifras las calcula el código (6.1).',
    code: 'Reglas puras en lib/ads/plan-rules.ts y estadística en lib/ads/plan-stats.ts (curva Conv = a·gasto^b, LMDI con ruido por factor, CUSUM, Wilson). Capacidades «de volumen» apagadas con menos de 15 leads al mes salvo que se enciendan por cuenta. Las R2/R3 llevan predicción con efecto numérico y esperan si la campaña está en «manos quietas». Umbrales «Planificación» editables en Ajustes.',
    tables: ['ads_plan_reviews', 'ads_plan_items', 'ads_plan_data', 'ads_campaigns', 'ads_daily_campaign', 'ads_change_events', 'ads_goals', 'ads_findings', 'ads_rule_runs', 'ads_audit_items', 'ads_term_daily']
  },
  {
    id: 'ads-planificacion-pantalla',
    lane: 'Decidir',
    name: 'Pantalla «Planificación» y «5 · ¿Dónde hay margen?» en la cuenta',
    description:
      'Por cuenta (botón «Planificación» y sección 5 del guion en la cuenta): semáforo, escenarios, secciones del guion con evidencia, «qué hacer» y la predicción de cada R2/R3; respuestas (hecho, el cliente lo quiere así, no aplica, más tarde); la calidad del lead que dice el cliente (90 días), capacidades de volumen por cuenta, sector, separaciones con motivo de negocio, «Probar en la mitad» y la revisión trimestral para copiar (PLAN-05). Borrador de anuncio (ANU-05) SOLO a petición, con longitudes, vetos y anclaje comprobados por código. La herramienta «ads_preguntar_cuenta» (INF-06) da lo mismo a los agentes, solo lectura y con fechas.',
    status: 'built',
    file: 'lib/ads/plan-views.ts',
    when: 'Al abrirla y al pulsar los botones.',
    ai: 'Redactor de anuncios Sonnet 5.5 (prompt «ads_redactor_anuncios») solo cuando una persona pide un borrador, con el examen aprobado sin críticas falladas y bajo el tope de IA de Ads; en simulado, borrador determinista sin gasto. Nunca se publica: se aplica a mano.',
    code: 'Ver con «view»; responder, ajustes, borradores, experimentos y «Rehacer» con «edit». Acciones en lib/ads/plan-actions.ts; decisiones en lib/ads/plan-decisions.ts; herramienta en lib/ads/plan-tool.ts.',
    tables: ['ads_plan_items', 'ads_plan_reviews', 'ads_plan_accounts', 'ads_experiments'],
    prompts: ['ads_redactor_anuncios']
  },
  {
    id: 'ads-aprendizaje',
    lane: 'Aprender',
    name: 'Aprendizaje: lo aplicado frente a su predicción, experimentos y referencia del sector',
    description:
      'Una vez al día (dentro de «ads.planificar»): las propuestas R2/R3 aplicadas de planificación (respondidas «hecho» o vistas en el historial de cambios de la agencia), de la auditoría y del lote de términos se evalúan al cerrar su ventana (28 días + 3 de madurez) contra su predicción, con el mejor control disponible (experimento → campañas no tocadas de la cuenta → antes y después): funcionó, no concluyente o perjudicó (APR-02). Experimentos dentro de una cuenta con mitades al azar reproducibles (APR-03). Memoria de resultados medidos por tipo de acción con caducidad de 12 meses: se enseña junto a cada propuesta, nunca la calla. Referencia del sector (APR-04, APR-05): medianas de búsqueda sin marca y punto de partida Beta por bayes empírico, SOLO en celdas con 3 o más cuentas; encogimiento campaña → cuenta → sector. Pantalla «Aprendizaje» (/dashboard/ads/aprendizaje), con horas frente a cuota (AGE-01) solo para administradores.',
    status: 'built',
    file: 'lib/ads/plan-stats.ts',
    when: 'Una vez al día; la referencia del sector, cada 7 días.',
    ai: 'Nada.',
    code: 'Diferencias en diferencias sobre logaritmos con varianza de Poisson; m del punto de partida entre 50 y 500. Benchmark solo interno (decisión 22). En simulado, dos «pares» por sector (solo cifras) para que dental y fontanería lleguen a 3 cuentas.',
    tables: ['ads_outcomes', 'ads_experiments', 'ads_sector_reference', 'ads_term_proposals', 'ads_audit_items']
  },
  {
    id: 'ads-pantallas',
    lane: 'Ver',
    name: 'Pantallas: Hoy, Cartera, Cuenta y Ajustes',
    description:
      'Hoy (Clientes → Google Ads): cobertura real, modo sombra, bandejas urgente / vencido / por decidir (5 + 3 y «N más por debajo del corte») / esperando a terceros / en seguimiento, con evidencia, días abierto y respuestas; descarga por cuenta y últimos cambios. Cartera: una fila por cuenta (cliente y nivel, gasto y ritmo, CPL 30 días frente a objetivo o línea base, conversiones 7 días, medición, hallazgos, último cambio, revisiones), gris lo no comprobado, ordenable. Cuenta: expediente mínimo. Ajustes (admin): conexión, descarga, cuentas, avisos y umbrales. Los hallazgos urgentes y vencidos de cuentas reales salen también en «Para ti».',
    status: 'built',
    file: 'lib/ads/views.ts',
    when: 'Al abrirlas.',
    ai: 'Nada.',
    code: 'Sin llamadas a Google para pintarse (todo sale de lo guardado), salvo «Probar conexión» (1 operación). Las cifras en la moneda de cada cuenta, sin sumar monedas. Permisos: ver con «view».',
    tables: ['ads_accounts', 'ads_settings', 'ads_change_events', 'ads_findings', 'ads_rule_runs', 'ads_account_reviews']
  }
];
