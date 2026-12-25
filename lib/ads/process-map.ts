// Mapa Visual del módulo Google Ads (nivel 3): cómo se conecta con la MCC, qué se descarga, cada cuánto, dónde se guarda y
// cómo sabe la herramienta si está ciega (MED-00). Se registra en lib/architecture-map/registry.ts (detailMapId «ads»).
// Diseño: docs/ads/DISENO-TECNICO-ADS.md v3 (paso 3 en §13). Todo es lectura de Google Ads.
import type { ProcessStep } from '@/lib/ai/clustering/pipeline';

export const ADS_PROCESS_MAP: ProcessStep[] = [
  {
    id: 'ads-conexion',
    lane: 'Conectar',
    name: 'Conexión «Conectar con Google» (OAuth propio de Ads)',
    description:
      'Desde el 30 nov 2026: Google Ads → Ajustes → Conexión con Google. Enric crea un cliente OAuth PROPIO de Google Ads en el mismo proyecto de Google Cloud (guía en pantalla con la URI de redirección para copiar), pulsa «Conectar con Google» y entra con su correo (ve varias MCC y cuentas sueltas). Se pide el permiso de Google Ads y el correo; se guarda cifrado el permiso permanente y el correo conectado. Errores de Google traducidos (URI que no coincide, permiso denegado o desmarcado, Workspace que bloquea la app, permiso caducado). Reconectar con OTRO correo quita el permiso al anterior; desconectar lo revoca en Google. Si Google deja de aceptar el permiso (modo «Prueba» de 7 días o revocado), la conexión queda «caducada», Salud lo marca crítico y llega un aviso. La clave JSON de una cuenta de servicio, la MCC principal, el token de desarrollador y la versión de la API quedan en «Avanzado». Con «SIM», todo simulado sin salir a internet (también «Conectar con Google»). Solo el superadministrador conecta, desconecta y elige.',
    status: 'built',
    file: 'lib/ads/client.ts',
    when: 'Al conectar (rutas /api/ads/google/conectar y /api/ads/google/callback) y en cada consulta de la descarga.',
    ai: 'Nada.',
    code: 'lib/ads/oauth.ts: estado firmado con AUTH_SECRET sin valor de reserva (cuenta + persona, 10 min), PKCE S256 con el verificador en cookie httpOnly solo para la ruta de vuelta, permisos adwords + openid email, sin include_granted_scopes; se comprueba que el permiso concedido incluye Google Ads; correo del id_token. El flujo solo arranca con un POST del propio panel (mismo origen). client.ts: un ÚNICO envoltorio de fetch con 4 destinos permitidos (searchStream, listAccessibleCustomers, mutate con prueba y oauth2 token/revocar); los secretos OAuth en un WeakMap privado; el token de acceso en un Map privado del módulo y su función sin exportar; connectionFor devuelve los ajustes sin ningún secreto cifrado; login-customer-id por cuenta con rutas de reserva (si Google dice «sin permiso» por esa MCC, se prueba la siguiente y se recuerda). Cupo por clase (lote 3A). Barreras en tests/arquitectura-guardrails.test.ts.',
    tables: ['ads_settings', 'ads_api_usage']
  },
  {
    id: 'ads-descubrir',
    lane: 'Descargar',
    name: 'Cuentas que ve el correo, elegir cuentas y vínculo con la ficha',
    description:
      'Trabajo «ads.descubrir». Con «Conectar con Google» (30 nov 2026): pide a Google las cuentas a las que el correo tiene acceso directo (customers:listAccessibleCustomers) y, de cada una, su jerarquía entera; guarda lo que ve (sin cuentas de prueba ni canceladas) con la MCC por la que se entra a cada una y las rutas de reserva (gestora de arriba primero, después id menor, acceso directo al final). En «Elegir cuentas» (buscador y casillas) una persona marca las de los clientes y pulsa «Guardar conexión»: esas se siguen; las desmarcadas dejan de seguirse (nada se borra); las seguidas que el correo ya no ve se dicen. Con la clave JSON (Avanzado), como antes: las cuentas finales bajo la MCC. En los dos casos vincula cada cuenta con el cliente cuya ficha la tiene en «Webs y cuentas → Google Ads» (si dos fichas la reclaman, no se vincula y se avisa).',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 24 h por la cola de trabajos, y al pulsar «Descargar ahora».',
    ai: 'Nada.',
    code: 'lib/ads/oauth-discovery.ts y oauth-rules.ts (planDiscovery: rutas deterministas, mainManager: la MCC principal para la sonda y Salud). Hasta 60 cuentas con acceso directo (cada una, una consulta de la clase «descubrir»). El id se normaliza a 10 dígitos al comparar. El vínculo «desde la ficha» se recalcula cada vez; el manual se respeta. Las cuentas simuladas nunca se vinculan a clientes. El nivel A/B/C es del cliente (ads_clients), no de la cuenta.',
    tables: ['ads_accounts', 'ads_oauth_discovery', 'ads_clients', 'ads_sync_state', 'client_assets']
  },
  {
    id: 'ads-alta-en-bloque',
    lane: 'Conectar',
    name: 'Alta en bloque: completar las fichas de las cuentas',
    description:
      'Desde el 11 dic 2026: Google Ads → Ajustes → «Completar las fichas de las cuentas en bloque» (y los pasos 3 y 3b del día cero). Lista las cuentas activas del modo actual a las que les falta algo (cliente, gestor de Google Ads, código postal del local principal o CPL máximo; un CPL que aún no se puede fijar queda «en espera») y propone el cliente de cada una con su confianza (alta, media, baja o sin propuesta) y su motivo. Gestor, código postal y CPL son del cliente y se editan en la primera fila de cada cliente. «Aplicar a las seleccionadas» confirma con el recuento por campo y cada «cambia X por Y», y devuelve el resultado por fila. Correos de la agencia: globales, se cambian en «Descarga y cupo».',
    status: 'built',
    file: 'lib/ads/alta.ts',
    when: 'Al abrir la pantalla (lee) y al pulsar «Aplicar» (escribe en la herramienta).',
    ai: 'Nada: el emparejamiento es determinista.',
    code: 'lib/ads/alta-rules.ts (puro): nombre normalizado (normClientName del núcleo, «S.L.» y formas jurídicas solo al final, palabras de la plataforma solo en los extremos, mínimo 3 letras) y dominio registrable de las URL finales ya descargadas (ads_landing_urls; sin dominios compartidos como wixsite sin subdominio, ni los de la agencia) frente a nombre, alias y webs de la ficha; un dominio en varias cuentas baja a «media»; empate = sin propuesta. Por defecto solo vienen marcadas las de propuesta alta. Aplicar (applyAdsBulkSetupAction, admin) va por fases: vínculos y seguir con las mismas funciones que la tabla de Ajustes (lib/ads/account-setup.ts; como mucho 5 cuentas nuevas por envío y un solo syncSchedules), gestor por el núcleo (ClientServicesSource.setResponsible, que nunca contrata el servicio), código postal en el local principal (saveLocation del núcleo) y, al final, el CPL provisional por cliente (provisionalGoalPreview / setProvisionalGoal: si el cálculo ya no da lo que se vio, no se fija). Cada campo lleva el valor que vio la pantalla: si cambió entretanto, no se aplica. Nada escribe en Google Ads.',
    tables: ['ads_accounts', 'ads_landing_urls', 'ads_goals', 'client_locations', 'client_assets']
  },
  {
    id: 'ads-estructura',
    lane: 'Descargar',
    name: 'Estructura, configuración, políticas y URL',
    description:
      'Trabajo «ads.estructura»: cuenta (estado, moneda, zona, autoetiquetado), campañas con su estrategia y objetivo (también el de las estrategias de cartera), presupuestos (los compartidos una sola vez), programación de anuncios, acciones de conversión, anuncios aprobados y rechazados por grupo, palabras rechazadas y URL de destino con gasto de 7 días (por anuncio y las que elige Google). Cada cambio de configuración queda como versión con fecha. Si una pasada se aplaza por cupo o falla, se vuelve a pedir al cambiar el día de cupo (09:00 de Madrid) o a las 6 h, la cuenta más atrasada primero; la programada no se repite si hay una completa de hace menos de 6 h.',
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
    when: 'Al cerrar ayer en el huso de cada cuenta (medianoche + 3 h + 10 min: 03:10 en Madrid; lib/ads/cierre.ts) y tres veces al día por reloj de Madrid: 06:30, 13:00 y 19:00 (tarea del planificador «google ads»). El latido cubre el día en curso.',
    ai: 'Nada.',
    code: '5 operaciones por cuenta y pasada, clase de cupo «vigilancia». El cierre se anota como hecho solo si su trabajo quedó encolado y también baja las horas 22 y 23 de ayer; sin cupo se repite una sola vez tras el reinicio (09:10-09:25 de Madrid). Las conversiones de ayer no cuentan en las reglas ni en el diagnóstico hasta las 15:00 de la cuenta (lib/ads/cierre-rules.ts). Lote 3A: la consulta por campaña y la de conversiones tienen versión mínima de respaldo (solo coste, impresiones, clics y conversiones): si Google rechaza un campo de la completa, entra la mínima, lo que no trae queda «sin dato» y se anota (Ajustes lo enseña); al día siguiente se vuelve a probar la completa. La fuente se da por atrasada a las 16 h. Las campañas eliminadas que salen en las métricas se dan de alta (el histórico no pierde nada). Las acciones de la MCC se guardan por su nombre de recurso. La foto de estado guarda la peor del día.',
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
    code: 'No se para en un tramo vacío (un cliente de temporada puede tener meses parados). El cursor va en ads_sync_state y solo avanza con el tramo entero. Los últimos 14 meses bajan al momento (clase «diaria») y ese tope nunca los frena; el resto, de fondo y con su tope de operaciones al día (Ajustes, 300 de partida): si no cabe, se aplaza y el tramo cortado se repite entero, sin duplicar filas.',
    tables: ['ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_sync_state']
  },
  {
    id: 'ads-relleno',
    lane: 'Descargar',
    name: 'Relleno de fondo: cuenta nueva y meses anteriores',
    description:
      'Trabajo «ads.relleno»: en una cuenta recién añadida baja 28 días por horas y 92 de grupos, palabras y anuncios el primer día; en todas, completa hacia atrás 13 meses de búsquedas (también las de Performance Max) y palabras clave, para comparar con el mismo mes del año anterior.',
    status: 'built',
    file: 'lib/ads/backfill.ts',
    when: 'La tarea «google ads» lo encola cada hora si a alguna cuenta le queda algo (a los 15 minutos de añadir una cuenta). Cada vuelta dura 4 minutos como mucho y sigue donde se quedó.',
    ai: 'Nada: no evalúa reglas, no crea lotes ni avisos y no usa el juez ni embeddings.',
    code: 'lib/ads/backfill-rules.ts (puro) decide el tramo: hacia atrás, 31 días como mucho y menos si la cuenta tiene muchas filas; si la respuesta pasa de 50.000 filas no se guarda y se parte por la mitad. El cursor va en ads_sync_state (métricas → «relleno») y solo avanza con el tramo guardado, que se sustituye entero: un corte no duplica. Lo urgente de una cuenta nueva usa la clase de cupo «diaria»; lo demás, «fondo» con 300 operaciones al día; gastado ese tope, sigue solo con lo urgente de otras cuentas nuevas. La primera carga de detalle y la pasada de mediodía se turnan por cuenta. Se para en 396 días, por debajo de los 400 que se guardan, y no se reabre. El avance que ve la gestora sale de lib/ads/avance-descarga.ts.',
    tables: ['ads_hourly_campaign', 'ads_daily_ad_group', 'ads_daily_keyword', 'ads_daily_ad', 'ads_detail_entity', 'ads_term_daily', 'ads_sync_state', 'ads_api_usage'],
    live: 'ads_relleno'
  },
  {
    id: 'ads-cortacircuitos',
    lane: 'Descargar',
    name: 'Cortacircuitos del cupo de Google',
    description: 'Si Google responde que el cupo del día está agotado, la herramienta deja de llamar un rato en vez de insistir, y después prueba con una sola consulta.',
    status: 'built',
    file: 'lib/ads/quota-breaker.ts',
    when: 'Antes de cada consulta a Google Ads y al recibir un «cupo agotado».',
    ai: 'Nada.',
    code: 'Espera 1, 2 y 4 horas (o lo que diga Google), sin pasar del cambio de día del Pacífico; al vencer, un cambio atómico elige la consulta que prueba y le da 10 minutos. Lo aplazado no cuenta como fallo de la fuente. Lo que confirma una persona (pausar, reanudar, negativas y optimización, con sus lecturas) no se frena. El tope propio de Ajustes llega a 13.500 de las 15.000 de Google.',
    tables: ['ads_settings', 'ads_api_usage']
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
    when: 'Cada hora por cuenta, de 07:00 a 23:00 de la zona de la cuenta. Las últimas horas de ayer llegan con el cierre.',
    ai: 'Nada.',
    code: '1 operación por cuenta y hora. Se guardan 60 días.',
    tables: ['ads_hourly_campaign']
  },
  {
    id: 'ads-estado',
    lane: 'Descargar',
    name: 'Estado cada 3 horas',
    description:
      'Trabajo «ads.estado»: estado de la cuenta, de sus campañas y de la aprobación de sus anuncios. Una cuenta suspendida o un anuncio rechazado con gasto se ven en horas, no al día siguiente.',
    status: 'built',
    file: 'lib/ads/cierre.ts',
    when: 'A las 08, 11, 14, 17 y 20 h de la zona de la cuenta; al terminar encola la evaluación.',
    ai: 'Nada.',
    code: '3 operaciones por cuenta y pasada, clase de cupo «vigilancia». No es la foto de estructura: solo toca las columnas de estado y no mueve su marca de descarga. Las palabras rechazadas se piden una vez al día, si aún no hay foto de políticas de hoy.',
    tables: ['ads_accounts', 'ads_campaigns', 'ads_campaign_status_daily', 'ads_ad_group_policy_daily']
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
    code: 'Sana si el último dato bueno tiene menos del doble de su frescura (latido y páginas 1 h en horario de servicio, métricas y cambios 6 h, estructura 24 h); caída con 3 fallos seguidos. Las reglas del paso 2 preguntan aquí antes de afirmar y, si no está sana o falta un día de su ventana, dicen «sin comprobar». Los fallos de Google ya no van al registro de errores: los avisa el hallazgo 15 (los errores internos, sí).',
    tables: ['ads_sync_state', 'ads_daily_coverage', 'ads_api_usage']
  },
  {
    id: 'ads-landing',
    lane: 'Vigilar',
    name: 'Páginas de destino con gasto',
    description:
      'Trabajo «ads.landing»: comprueba las 20 URL de destino con más gasto en 7 días y, además, hasta 5 páginas ya dadas por caídas con su aviso vivo que quedaron fuera de esas 20, mediante el rastreador seguro. D1 separa el destino comprobable de la URL original: quita seguimiento identificado y no pide direcciones con marcas irresolubles (no comprobable, nunca caída). La URL guardada y su identidad histórica se conservan. En tiendas comprueba la página y las etiquetas, sin buscar formulario ni resolver su destino. Sin tipo explícito, una ausencia de formulario solo sirve como evidencia si antes se vio uno. Caída = DNS, TLS, conexión, 404, 410 o 5xx; 403/429 = no comprobable. Las cuentas simuladas nunca salen a internet.',
    status: 'built',
    file: 'lib/ads/landing.ts',
    when: 'Cada hora por cuenta, de 07:00 a 23:00 de la zona de la cuenta; al terminar encola la evaluación.',
    ai: 'Nada.',
    code: 'Un fallo suelto no avisa: hacen falta dos seguidos con al menos 10 minutos entre ellos (un fallo a menos de 10 min del anterior no suma). Solo lectura (GET, sin seguir redirecciones, solo direcciones públicas). Paso 5 (MED-18 y MED-16): una vez al día (cada hora si falló) lee además el formulario de la página SIN ENVIAR NADA (lib/ads/form-check.ts): <form> con sus campos, formularios incrustados de GoHighLevel, HubSpot, Typeform… y teléfono; huella de su estructura (un cambio queda fechado para la medición rota) y el nombre de su destino resuelto por DNS (al destino no se le pide nada). Sigue hasta 3 redirecciones solo para leer el formulario. El envío real de un lead de prueba es la decisión 15 de Enric (línea roja).',
    tables: ['ads_landing_urls', 'ads_sync_state']
  },
  {
    id: 'ads-reglas',
    lane: 'Vigilar',
    name: 'Reglas de los hallazgos (lista cerrada)',
    description:
      'Cálculos puros, uno por hallazgo de la lista cerrada: «cuenta_no_sirve» (1: estado o 0 impresiones en las últimas horas de servicio cuando se esperaban ≥ 12), «rechazo_con_gasto» (2: grupo sin anuncio aprobado o palabras rechazadas en campaña con gasto de 14 días), «landing_caida» (3), «campana_parada_desbocada» (4: parada por horas con ≥ 12 impresiones esperadas, o ayer −70 % frente a la mediana de 4 semanas; desbocada frente a lo típico, un día por encima de 2,1 × su presupuesto (interrupción solo si el exceso sobre ese umbral llega a 3 × el suelo; si no, parte) o el mes por encima de 30,4 × el diario), «pausado_aportaba» (6: pausada que daba > 10 % de los leads, con quién la pausó), «ritmo_gasto» (8: proyección del mes con la forma de cada día de la semana de 4 semanas y el nivel de los 7 últimos días; tras un cambio de presupuesto, solo los días posteriores y «sin comprobar» con menos de 3; banda de ±20 % a ±10 % y la cifra de presupuesto diario recomendada; presupuesto agotado antes de las 14:00 en 3 de 7 días y confirmado), «cambio_ajeno» (11: del cliente o de Google en algo con gasto), «medicion_rota» (12: binomial negativa día a día por acción primaria, sin las de llamada, y de la cuenta entera; dos niveles, sospecha y alarma; con la firma (a) del CRM, el cambio de formulario y la prueba del formulario en la evidencia) y «fuente_sin_datos» (15: MED-00). La 3 incluye desde el paso 5 el formulario desaparecido o con destino inexistente (tres comprobaciones con una hora entre ellas), y la 6 el cierre del cliente sin pausar y la reactivación tras el cierre (EST-10). Las del paso 5 (5, 7 y 14) están en lib/ads/signal-rules.ts.',
    status: 'built',
    file: 'lib/ads/finding-rules.ts',
    when: 'Dentro de cada evaluación.',
    ai: 'Nada (son cálculos).',
    code: 'Cada regla declara fuentes y ventana de días: si una fuente no está sana o falta un día completo, dice «sin comprobar» y no afirma nada. Un día cubierto sin fila es 0; uno sin cubrir, «sin dato». Nunca acusa fuera de la programación de anuncios. Medición (mejora D1): esperanza de cada día de la racha = sus clics × tasa de las 8 semanas previas por fecha de conversión; P(racha a cero) = Π (k/(k+e_d))^k día a día (no la fórmula de una ventana sobre la suma, que retrasaba la alarma semanas); k estimada de la cuenta solo con datos suficientes (Σe² ≥ 50), si no la de partida (5) o la estimada si es más prudente, y la evidencia dice cuál. Alarma con p < α (0,1 %); sospecha con p < 2 %, al menos 2 días y una segunda señal (el CRM sí recibió leads de Google, el formulario cambió o la prueba del formulario falla), con confianza media; sin segunda señal solo queda en el motivo. Por acción con ≥ 30 conversiones y además la cuenta entera (suma de acciones salvo llamadas) con ≥ 15; si alguna acción ya avisa, la de la cuenta calla. Cuenta sin conversiones (24 dic, accountSilence): todas las acciones principales, llamadas incluidas, a cero al menos 3 días maduros seguidos, con p < 1 % en su propia cuenta (base de 8 semanas; hasta 26 con menos de 30 conversiones) y los clics por encima de la mitad de lo normal. Es la única rama de la medición que interrumpe y sustituye a las de cada acción; si ni en 21 días llegaría al 1 %, se queda en el panel. La primera conversión la cierra (silenceBroken) aunque ya no se pueda probar nada, y la siguiente racha vuelve a avisar. Su clave es la de la cuenta y hereda la fila, la tarea y las respuestas de la acción que ya estaba abierta (adoptAbsorbed). Una página caída no la tapa: va dentro como causa probable. Clics fuera de su banda o sin datos: «sin datos para afirmar» y el hallazgo vivo no se resuelve a ciegas. Ritmo sin acuerdo: solo avisa de pasarse (la suma de presupuestos es un techo). Mejoras D3, D4, D6 y D10 (29 nov): «parada» por horas con impresiones ESPERADAS ≥ 12 (media de las semanas de referencia sin festivos; el tramo se alarga de 3 a 8 horas de servicio hasta llegar), y no es parada si hoy ya gastó el 90 % del presupuesto (es «agotado»); «parada» diaria frente a la mediana de 4 semanas; si hoy o ayer es festivo en el calendario del diagnóstico (ads_diag_events y el del núcleo), va al parte con confianza media. «Desbocada» diaria: un día por encima de 2 × su presupuesto (interrupción si ≥ 3 × el suelo) o el mes hasta ayer por encima de 30,4 × el diario × días ÷ días del mes × 1,15 (desde el día 8); con un cambio del importe en la ventana, «sin comprobar». «Desbocada» de hoy (latido): por encima de 2,1 × su presupuesto diario y de 1,5 × lo típico a esa hora (Google puede gastar hasta 2 × en un día), sin mirar las conversiones; interrumpe si el exceso llega a 3 × el suelo. «Agotado antes de las 14:00»: 3 de los últimos 7 días con latido y una confirmación (cuota perdida por presupuesto de 7 días ≥ 10 %, ponderada por elegibles, o tarde por debajo del 40 % de sus semanas); maximizar conversiones sin objetivo, «para que lo sepas». Ritmo: proyección con el gasto medio por día de la semana de 4 semanas y presupuesto diario recomendado. Umbrales editables en Ajustes.',
    tables: ['ads_settings', 'ads_diag_events']
  },
  {
    id: 'ads-evaluar',
    lane: 'Vigilar',
    name: 'Evaluación y ciclo de vida de los hallazgos',
    description:
      'Trabajo «ads.evaluar» por cuenta: foto de lo descargado, salud de sus fuentes y reglas. Las horarias (1, 2, 3, 4 y 15) en cada evaluación; las diarias (6, 8, 11 y 12) solo cuando sus fuentes traen datos nuevos (métricas o cambios: cada 6 h y a las 06:30), al cambiar de día, a las 15:00 de la cuenta (las conversiones de ayer empiezan a contar) o si la última vez no se pudieron comprobar. Guarda el resultado de cada regla (la cabecera de Hoy cuenta los «sin comprobar») y los hallazgos.',
    status: 'built',
    file: 'lib/ads/findings.ts',
    when: 'Al terminar cada descarga de métricas, latido o páginas (encolada, una abierta por cuenta); «Evaluar ahora» en Ajustes. La MCC entera (hallazgo 15 de agencia) y, desde el lote 3.5 (B4), la regla 15 de cada cuenta seguida (evaluateSourceHealth: sin red ni cola, solo el estado de las descargas), cada hora desde el planificador «google ads»: si los procesos de una cuenta se paran, «nuestra fuente sin datos» sale igual.',
    ai: 'Nada.',
    code: 'Una causa = un hallazgo vivo (índice único); cada aparición nueva es un episodio. Precedencia 15 > 1 > 4 > 3 > 2 > 5 > 12 > 8/6/11/7/14: lo inferior sobre la misma cuenta o campaña queda como evidencia del superior. Solo se resuelve si la regla se evaluó con fuentes sanas y ya no lo ve; con «sin comprobar» queda «sin comprobar desde…». De medianoche a que llega ayer (el cierre de las 03:10 o, si falla, las 06:30), si a la regla solo le falta el día de ayer, se conserva su última evaluación y sus hallazgos no se tocan (lib/ads/espera-ayer.ts); deja de conservarse si una descarga posterior al cierre no completa ayer, con 3 fallos seguidos, a las 16 h sin métricas o si falta también anteayer. Un descarte vigente no reabre la causa; un silencio vencido vuelve como «vencido». Las cuentas simuladas se evalúan (para Hoy) pero nunca avisan.',
    tables: ['ads_findings', 'ads_rule_runs', 'ads_goals', 'ads_review_requests']
  },
  {
    id: 'ads-avisos',
    lane: 'Avisar',
    name: 'Avisos por persona y canal (modo sombra por defecto)',
    description:
      'Tarea del planificador «ads avisos»: con los avisos apagados (modo sombra, por defecto) no envía nada. Encendidos en Ajustes, manda cada interrupción abierta no avisada a quien toque según Ajustes → Avisos y tareas (el dueño, el gestor de la cuenta o una persona con ficha) y por su canal (Telegram, correo o los dos); sin reparto, al dueño por Telegram solo los cinco casos aprobados (24 dic: cuenta que no puede servir, campaña parada, gasto disparado, rechazo con gasto y cuenta sin conversiones) y el técnico; el resto, página caída incluida, solo en Hoy; un tipo estadístico en «Nada» se queda en Hoy (estado «silencio») y el parte del dueño lo cuenta en una línea. Interrupciones solo en horario laboral de la cuenta, con un tope por persona al día por Telegram (las demás, juntas en un mensaje; el correo no cuenta). Parte de la mañana por persona, con solo sus tipos, a su hora de inicio en su zona (el dueño, al empezar el horario de avisos): 5 decisiones + 3 «para que lo sepas» y «N más por debajo del corte». Tanda 3B (29 nov): lo urgente (hechos y lanzamiento) sale siempre solo y no cuenta para el tope; el resto, por gravedad y exposición, y lo que pasa del tope, junto como mucho cada 2 horas. Cada aviso lleva la cuenta con su número, el enlace al hallazgo y los botones «Ya está», «Lo hago yo» y «Mañana». El correo, junto como mucho cada 15 minutos (cada 2 horas pasados 6 en el día). Causa común: si 3 cuentas o más (o el 20 %) abren lo mismo de entrega o medición en 6 horas, un solo aviso de agencia. El parte del dueño sale siempre (aunque su canal esté en «Nada»: entonces por Telegram), con «Comprobadas X de Y cuentas · datos completos hasta ayer · cupo de ayer» (lote 3.5: «comprobada» exige también el día de ayer completo, y el cupo es el del día que acaba de cerrar, con las operaciones de vigilancia aplazadas); si no se puede calcular, lo dice; los lunes, las reglas que llevan más de 7 días sin comprobarse. En modo sombra, al dueño le siguen llegando «nuestra fuente sin datos» (bot de Sistema) y el parte con el estado de la herramienta y la cifra de las últimas 24 h (hallazgos nuevos y cuántos habrían sido interrupción).',
    status: 'built',
    file: 'lib/ads/alerts.ts',
    when: 'Cada 30 s (solo el proceso líder). Interrupciones en el horario y los días de Ajustes (hora de Madrid; un festivo nacional cuenta como domingo y lo pendiente sale el siguiente día de avisos); entre el cierre de ayer y las 06:30, solo la de una cuenta que no sirve; el parte de cada persona desde su hora de inicio y hasta 6 horas después, en sus días.',
    ai: 'Nada.',
    code: 'Reparto puro en lib/ads/avisos-rules.ts (resolveRecipients, routesFor, isMutedKind): un aviso con destinatario que no lo puede recibir va al dueño (regla dura); TELEGRAM_KINDS es lo que sale sin reparto; la cuenta que no sirve, el rechazo y el técnico nunca se callan. E2: «sin impresiones desde las HH:00» es urgente pero no un hecho (sin tarea automática). E4: la causa común solo junta lo que empieza hasta 24 h después de abrirse, no cuenta cuentas vistas hace menos de 48 h y se cierra a las 48 h. Telegram solo por la cola del núcleo (notifyOwner / notifyMember; urgentes: hechos con canal interrupción y confianza alta (1, 2, 3 y, del 4, solo el cero de verdad de ayer) y el lanzamiento; isFactFinding / isUrgentFinding). Tope (interruptionPlan) y correo (mailPlan) por persona; lo que espera no se marca y vuelve en la pasada siguiente. Causa común en lib/ads/findings.ts (evaluateCommonCause, hallazgo de agencia «comun:<tipo>»; los individuales quedan como evidencia y no interrumpen); lo que puede serlo espera 10 minutos antes de salir. R6: «crítico» en Salud con media cartera sin comprobar (con 2 o 3 cuentas, todas) o un error de credencial global (la clave, el token, la MCC o la mitad de las cuentas; una cuenta suelta con permiso denegado es «aviso»: ¿desvinculada?), y ante ese error global se encola «descubrir» (como mucho una vez por hora; lib/ads/health.ts y credentialScope en avisos-rules.ts); correo por teamMail (buzón del agente, clave de idempotencia; en modo pruebas, a la copia oculta). Una entrega por hallazgo, destino y canal en ads_alert_deliveries (índice único; clave con el hash de la causa y el episodio); los correos fallidos se reintentan hasta 5 veces. «Nuestra fuente sin datos» al dueño con el bot de Sistema y fuera del tope. Nunca en modo simulado. Contexto del reparto (equipo por teamDirectory, gestor por taskOptions con el servicio google_ads) en lib/ads/avisos.ts. Festivos: solo los nacionales de lib/ads/festivos-es.ts (inAlertWindow); el parte de la mañana no los descuenta.',
    tables: ['ads_findings', 'ads_settings', 'ads_alert_routes', 'ads_alert_people', 'ads_alert_deliveries']
  },
  {
    id: 'ads-avisos-tareas',
    lane: 'Avisar',
    name: 'Tareas de los avisos (con aprobación o automáticas)',
    description:
      'Tarea del planificador «ads tareas»: por cada hallazgo abierto de un tipo con tarea en Ajustes → Avisos y tareas, UNA propuesta con la lista habitual del cliente, el responsable (gestor de la cuenta, dueño o una persona) y la fecha, sin IA. «Con aprobación»: sale en Google Ads → Hoy («Tareas por aprobar», con lista, responsable y fecha editables), en Para ti (solo el dueño) y, con los avisos encendidos, en el Telegram del dueño con ✅ / ✖️. «Automática»: solo en los hechos (1, 2, 3 y el cero de verdad del 4) con canal interrupción y confianza alta, lista habitual y avisos encendidos; lo rebajado (festivo, al parte, confianza media) y el lanzamiento pasan por aprobación. Aprobar ejecuta «Encargar» del hallazgo, que crea la tarea con cuenta y número, campaña, enlace al hallazgo, evidencia y «Qué hacer». Si los datos dejan de verlo con la tarea abierta, se comenta en ella por la bandeja de salida de Operaciones (WorkSource.commentTask), una vez y sin cerrarla. La pantalla lista las cuentas sin gestor de Google Ads con enlace a su ficha. Si ya hay una tarea abierta de la misma causa, se enlaza; si el hallazgo se cierra antes, caduca.',
    status: 'built',
    file: 'lib/ads/avisos-tasks.ts',
    when: 'Cada 30 s (solo el proceso líder); trabaja cada minuto. Aprobar o descartar, al pulsar en Hoy o en Telegram.',
    ai: 'Nada (la lista, el responsable y la fecha salen de taskOptions y se pasan explícitos).',
    code: 'Nunca tarea con el tipo 15, en cuentas sin cliente ni simuladas; nada automático en modo sombra. Reclamación atómica (UPDATE … WHERE status pendiente RETURNING): web, Para ti y Telegram a la vez crean una sola tarea, y el encargo lleva la clave de idempotencia ads:f:<hallazgo>:<n> (NewTaskInput.dedupeKey; Operaciones no crea otro con la misma clave). Una propuesta que se quede «creando» no se reintenta sola. Aprobar: el dueño o un admin, comprobado en el servidor (canApproveAdsTasks). Quién aprobó, cuándo, por qué vía y con qué resultado queda en la propuesta. Decidida por otra vía, el aviso de Telegram pierde los botones (closeNotice). Pantalla de reparto (admin): matriz agrupada en hechos, estadísticos y técnicos, «copiar de…», qué tramo le falta a cada persona, vista previa de la última semana sin enviar nada y «Enviarme una prueba» solo a uno mismo (lib/ads/avisos-views.ts). En Hoy, filtro «lo mío».',
    tables: ['ads_task_rules', 'ads_task_proposals', 'ads_finding_responses', 'ads_alert_routes']
  },
  {
    id: 'ads-decisiones',
    lane: 'Decidir',
    name: 'Respuestas, revisiones y objetivo provisional',
    description:
      'Las ocho respuestas del gestor a un hallazgo (hecho, lo hago yo, esperando al cliente con fecha, el cliente lo quiere así con motivo, ya lo sabía, no es un problema con motivo, posponer 1/7/28 días como mucho 2 veces, encargar), «Marcar revisada» con nota de una línea (próxima según el nivel: A 7, B 14, C 30 días) y «Fijar objetivo provisional» (coste / conversiones primarias de los 90 días previos sin los 7 últimos; mínimo 15; congelado; nunca en nivel A). Mejora UX P0 (U3, 29 nov): «Deshacer» la última respuesta en la propia tarjeta y «Reabrir» un descartado en los cerrados de la ficha (quita el silencio y el descarte de la causa; lo resuelto por la herramienta no se reabre a mano), con rastro de quién y cuándo en la evidencia.',
    status: 'built',
    file: 'lib/ads/decisions.ts',
    when: 'Al pulsar los botones de Hoy y del expediente de la cuenta.',
    ai: 'Nada.',
    code: 'Las respuestas ajustan presentación y silencios, nunca la detección ni los umbrales (investigación 7.4). «Encargar» crea el encargo por la fuente de trabajo del núcleo si la cuenta tiene cliente; es el único camino que crea la tarea de un hallazgo (aprobar una propuesta de «Avisos y tareas» lo ejecuta, y pulsarlo a mano cierra la propuesta pendiente). Permisos: responder, deshacer o reabrir (reopenAdsFindingAction), revisar y fijar objetivo con «edit»; avisos, umbrales y «Evaluar ahora» con «admin». Nada escribe en Google Ads.',
    tables: ['ads_finding_responses', 'ads_account_reviews', 'ads_goals', 'ads_clients']
  },
  {
    id: 'ads-auditoria-datos',
    lane: 'Descargar',
    name: 'Datos de la auditoría de higiene (consultas aisladas)',
    description:
      'Trabajo «ads.auditar» (paso 3), primera parte: pide aparte lo que necesitan los controles de higiene, en grupos con su propio error: configuración de red, zona y DSA de cada campaña, AI Max y automatización de recursos, fechas de migración de Google, tipos de grupo y de anuncio, suscripciones de recomendaciones, exclusiones de la cuenta, recursos de llamada (diarios); reparto por redes, ubicación del usuario, zonas segmentadas con sus nombres, términos de búsqueda (los 1.000 de más gasto) y recomendaciones con el nivel de optimización (semanales). Lote 6C (G6): negativas de campaña, listas de negativas con sus campañas y sus negativas, y las palabras clave activas (semanal); enlaces de sitio de cuenta y de campaña (diario) con una petición GET a cada página como un visitante (15 por pasada, de 5 en 5, siguiendo hasta 3 redirecciones; 404/410 rota a la primera, 5xx o red con dos fallos seguidos a 10 minutos o más; 401/403/429 «no comprobable»; las cuentas simuladas nunca salen a internet). Si un campo no existe en la v26, solo sus controles quedan «sin comprobar» con el error literal de Google; la estructura diaria y las interrupciones no se tocan.',
    status: 'built',
    file: 'lib/ads/audit-queries.ts',
    when: 'Cada 24 h por cuenta (cada grupo cuando le toca por edad: 1 o 7 días), al terminar el histórico de una cuenta nueva y con «Pasar la auditoría ahora».',
    ai: 'Nada.',
    code: 'Unas 19 operaciones la primera vez y ~9 al día después (≈ 250 al día con 25 cuentas; clase de cupo «diaria», «Repetir» la baja a «fondo»). Las 5 consultas del lote 6C están en la sonda de compatibilidad. El cupo agotado para sin contarlo como fallo. Solo lectura (consultas GAQL). Campos marcados «no verificados» en el diseño §13.9. En simulado, un caso de cada control y una ficha simulada por cuenta.',
    tables: ['ads_audit_data']
  },
  {
    id: 'ads-auditoria',
    lane: 'Vigilar',
    name: 'Auditoría de higiene de entrada y vigilancia (EST-07, EST-06)',
    description:
      'Trabajo «ads.auditar», segunda parte: 20 controles puros por tandas (0 propiedad, accesos y línea base congelada de 90 días; 1 conversiones, lo que caduca en febrero de 2027, AI Max, textos automáticos y negativas ya puestas que bloquean una palabra clave activa o un término que convirtió en 90 días (lote 6C; lote final: una negativa exacta frente a una palabra clave de frase o amplia no cuenta, y una lista enlazada que llega vacía deja el control «sin comprobar»); 2 enlaces de sitio rotos (lote 6C), 2 socios de búsqueda, Display en Búsqueda, «presencia o interés», exclusiones de contenido, zona real, lugares fuera de zona en los términos, marca y competencia, redes de PMax y páginas elegidas por Google; 3 recomendaciones que se aplican solas, recomendaciones cribadas y recurso de llamada), cada uno bien / mal / sin comprobar con su evidencia, qué hacer a mano y el gasto expuesto. La primera vez crea la auditoría de entrada con su fecha; después, vigilancia diaria (un control nuevo entra en la auditoría vigente con su primer resultado, sin «Repetir»): mal → bien = corregido, bien → mal = reapareció, con el cambio del cliente o de Google que lo explica (va como evidencia del hallazgo 11 «cambio_ajeno»). No crea hallazgos visibles: la lista cerrada de 15 no crece.',
    status: 'built',
    file: 'lib/ads/audit.ts',
    when: 'Con los datos de la auditoría (arriba). «Repetir la auditoría» crea otra y deja la anterior como sustituida.',
    ai: 'Nada (son reglas y una prueba de Poisson para el CPL antes y después de AI Max).',
    code: 'Reglas en lib/ads/audit-rules.ts con umbrales editables en Ajustes (socios avalados con 3 conversiones y CPL ≤ 1,2 ×; fuera de zona 10 %; marca 10 %; PMax un tercio; páginas 20 %; AI Max 1,3 ×; frescura de la ficha 6 meses). Un «mal» que depende de un dato de la ficha sin confirmar o viejo (NEG-07) queda «confirmar con el responsable» y no entra en los 3 del guion. Las R2/R3 en «mal» llevan predicción previa (hipótesis, métrica, efecto esperado con intervalo, 28 días y vuelta atrás; APR-01), que se aprueba al responder «hecho». «Sin comprobar» no corrige ni acusa. Lista de lugares provisional (lib/ads/places-es.ts).',
    tables: ['ads_audits', 'ads_audit_items', 'ads_audit_data', 'ads_client_facts', 'clients', 'client_locations', 'client_competitors']
  },
  {
    id: 'ads-auditoria-revision',
    lane: 'Decidir',
    name: 'Paso 4 del guion: «¿dónde se va el dinero sin resultado?»',
    description:
      'En la cuenta, los 3 primeros controles en «mal» (primero lo que reapareció, luego por tanda y gasto) con su evidencia, qué hacer y la predicción; la auditoría completa por tandas (también lo que está bien y lo que no se pudo comprobar); los datos de la ficha que usa con su fecha y «Confirmar»; «Marcar auditoría leída», «Repetir» y «Copiar informe» (INF-05, por tandas con el gasto expuesto; no se envía a nadie). Respuestas: hecho, el cliente lo quiere así y no aplica (con motivo: no-acción registrada) y más tarde. En Cartera, columna «Auditoría»: pendiente (sin auditar o por leer) / hecha, y «reapareció».',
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
      'Trabajo «ads.terminos», primera parte: términos de búsqueda por día (92 días cerrados para cubrir 90 maduros; las cuentas antiguas recuperan la cobertura que falta; después desde 3 días antes del último dato, sin recortar recuperaciones más largas), los de Performance Max y el origen del emparejamiento (palabra clave, AI Max, amplia) en consultas aisladas, y las palabras clave positivas activas para no proponer negativas que las bloqueen. Un fallo o falta de cupo de PMax mantiene pendiente su recuperación de 92 días, aunque la descarga principal vaya bien. Normaliza cada término (sin tildes, conservando la ñ) y estima el gasto oculto por privacidad (coste de la campaña menos el de sus términos visibles, solo en días completos). Se guardan 400 días.',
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
    ai: 'Embeddings (capa de lib/ai) solo para no preguntar al juez lo claramente relacionado, con un umbral relativo a la cuenta, y (mejora D8) para ordenar: lo muy poco parecido a los servicios (bajo el percentil 10 de la cuenta) va primero al juez; juez Haiku 5.5 (prompt «ads_juez_terminos», v2 desde la migración 0094: «presupuesto gratis», «primera consulta gratuita», «salario» para un laboralista, «casero» como arrendador y las calles son clientes posibles) para términos sin conversiones reales (< 0,5), sin protección y con al menos 1 clic (mejora D8: la cola larga también; tope de 200 preguntas nuevas por lote: lo que ya está en la caché no ocupa plaza y la cola larga entra lote a lote; las preguntas se mezclan con una semilla de cuenta y día antes de partirlas en lotes, para que la guarda de lote anómalo vea lotes mezclados), por lotes de 25, con caché por término y huella de la ficha, confianza mínima 0,85 y sus propuestas en un grupo propio («según el juez»): exacta por término y, si 3 o más ajenos comparten un fragmento «puro» (buscado con código, sin coste de IA), una frase R2. Solo trabaja con el examen aprobado y sin críticas falladas, y bajo el tope mensual de IA de Ads (todo ai_jobs «ads_…»). En simulado, juez y similitud simulados: cero gasto. La IA nunca decide sola: el lote lo aprueba una persona.',
    code: 'Reglas puras en lib/ads/term-rules.ts y estadística en lib/ads/term-stats.ts (mismas cifras que calc_v3.py). Con la medición rota (hallazgo 12) no hay propuestas del juez ni de la estadística. Mejora D7: «gratis» junto a presupuesto, consulta o valoración no cuenta; léxico por sector (abogado y asesoría, inmobiliaria, motor); una calle con nombre de ciudad no es otra ciudad y los topónimos ambiguos piden preposición; las palabras de intención de compra («precio», «opiniones»…) nunca son fragmento; una conversión fraccionada (< 0,5) no blinda, pero lo que la toca va R2. R2 (se pega a mano, nunca con un clic): la frase «gratis» sola siempre (bloquearía también «presupuesto gratis» aún no visto), frases de «curso» con menos de 3 términos o con un servicio, frases que también bloquearían un término no ajeno, la cola larga del juez (< 0,25 × CPL) y los fragmentos. Umbrales editables en Ajustes (gasto mínimo y confianza del juez, tope por lote, 20 % del día, fragmentos, suelo de similitud).',
    tables: ['ads_terms', 'ads_term_judgments', 'ads_term_batches', 'ads_term_proposals', 'ads_term_rules', 'ads_findings', 'ads_rule_runs'],
    prompts: ['ads_juez_terminos']
  },
  {
    id: 'ads-terminos-pantalla',
    lane: 'Decidir',
    name: 'Pantalla «Lote de términos»',
    description:
      'Por cuenta (botón «Lote de términos» en la cuenta y banda «Lotes de términos» en Hoy). Lote 6A (U13, G6): en el orden en que se trabaja (propuestas → lista para pegar y «Aplicar» → sin propuesta → fragmentos → listas → estado plegado); los grupos del juez y los que llevan frases que a veces venden piden confirmación y todo grupo aprobado se puede deshacer 10 s; «Marcar como pegadas a mano» deja lo aprobado como «pegada a mano, sin verificar» con fecha y quién (solo anota: no escribe en Google Ads) para que el lote no quede abierto si el historial no lo recoge; lote final: esas marcas no cuentan en el informe al cliente ni en lo medible hasta que el historial de cambios las vea (entonces pasan a verificadas solas), y «Quitar la marca» las devuelve a «por pegar» mientras el lote sea el vigente; la confirmación de «Aplicar» enseña campaña por campaña lo que se escribe; y la tabla de fragmentos de 1 y 2 palabras del periodo (gasto, clics, conversiones, coste por conversión y términos; ordenable; «No ofrece» y «Proteger» a una lista). Además: estado del lote (gasto revisado, gasto oculto por privacidad, simulación previa, juez y embeddings, medición), grupos por motivo con recuento y gasto, «Aprobar el grupo», sacar excepciones con motivo (el juez lo verá como criterio y no se vuelve a proponer en 90 días), dudosos / vigilar / protegidos con «Proteger», listas «no ofrece» y «protegidos», y la salida lista para pegar ([exacta] y "frase" por campaña), el CSV para Google Ads Editor y el enlace a Google Ads. Nada escribe en Google Ads: aplicar con un clic es la decisión 9 de Enric.',
    status: 'built',
    file: 'lib/ads/term-views.ts',
    when: 'Al abrirla y al pulsar los botones.',
    ai: 'Nada (enseña lo que decidió el juez y por qué).',
    code: 'Ver con «view»; aprobar, sacar, listas, marcar pegadas y crear el lote con «edit». Lo aprobado sigue en el lote siguiente hasta que aparece en el historial o se marca pegado a mano. Fragmentos: una consulta agrupada por término del periodo del lote (lib/ads/term-fragments.ts, puro), solo los que se repiten en 2 o más términos, los 200 de más gasto.',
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
    ai: 'Embeddings (capa de lib/ai, función «ads_sintonia_embeddings») solo para la sintonía: similitud, no razonamiento. Dentro del tope mensual de IA de Ads. En simulado, trigramas: cero gasto. Con Gemini, la capa pide a ritmo (4 a la vez, ≈ 85 por minuto) y ante el límite por minuto espera y reintenta; el límite diario falla y lo dice.',
    code: 'Unas 2 operaciones al día por cuenta más ~12 a la semana (≈ 90 al día con 25 cuentas). Consultas en lib/ads/plan-queries.ts, simulado en lib/ads/sim-plan.ts. Nada escribe en Google Ads. Simulaciones (2 dic 2026): Google da varias por campaña y tipo (TARGET_CPA en UNIFORM y SCALING); se queda UNA con criterio fijo (pickSimulations: UNIFORM > DEFAULT > SCALING, luego el rango más reciente), y los guardados secundarios (archivo diario, calidad diaria, etiquetas) tienen su propio control: si fallan, el dato del día sigue valiendo para las reglas.',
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
    code: 'Reglas puras en lib/ads/plan-rules.ts y estadística en lib/ads/plan-stats.ts (curva Conv = a·gasto^b, LMDI con ruido por factor, CUSUM, Wilson). Ads v2 D2: ventanas comparables hasta el último día maduro común, conservando su duración; cuota y métricas de los mismos extremos. Evaluaciones ancladas a eventos esperan la madurez sin desplazar el evento. Carga de históricos y cobertura filtrada por tenant. Capacidades «de volumen» apagadas con menos de 15 leads al mes salvo que se enciendan por cuenta. Las R2/R3 llevan predicción con efecto numérico y esperan si la campaña está en «manos quietas». Umbrales «Planificación» editables en Ajustes.',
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
    id: 'ads-experto',
    lane: 'Ver',
    name: '«Pregunta a la IA»: el experto que explica la cuenta (rediseño E9)',
    description:
      'Botón en cada sección de la cuenta (Resumen, Rendimiento, Términos, Hoy, Datos, Planificación) y chat en la ficha: preguntas preestablecidas de la sección o texto libre. El código calcula la respuesta (vistas de lib/ads/expert-select.ts sobre lo que ya enseñan las pantallas) y la IA solo la explica en lenguaje natural. Aislado a la cuenta abierta: la manda la página, la comprueba el servidor y el modelo no tiene herramientas ni ve otra cuenta.',
    status: 'built',
    file: 'lib/ads/expert.ts',
    when: 'Cuando una persona pregunta; se responde sin esperar dentro de la acción y la pantalla consulta.',
    ai: 'Haiku 5.5 (prompt «ads_experto», esfuerzo bajo) redacta la explicación escribiendo cada cifra y cada nombre por referencia ({c3}, {n1}); el código pone los valores. Si escribe un número a mano o una referencia inventada, un reintento y, si vuelve a fallar, se enseña la respuesta sin IA. Solo con el examen aprobado para la versión actual del paquete, bajo el tope de IA de Ads y con el chat por debajo de la mitad del tope.',
    code: 'Qué vista responde: la de la pregunta preestablecida o el enrutador por palabras clave (lib/ads/expert-router.ts, sin IA; si no encaja, «todavía no sé» y queda registrada). Qué es «llamativo» (p. ej. sin conversiones con 3 o más esperadas) y «CPL alto» lo deciden reglas. Permiso «view»; una pregunta pendiente a la vez por persona y 40 al día. Cuenta simulada o IA apagada: respuesta de plantilla sin gasto. Correos fuera de los avisos. Se guardan 180 días (con las purgas de Ads encendidas).',
    tables: ['ads_expert_questions'],
    prompts: ['ads_experto']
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
    id: 'ads-senales-datos',
    lane: 'Descargar',
    name: 'Después del clic: leads del CRM, llamadas y formularios de Google',
    description:
      'Paso 5. Trabajo «ads.senales» por cuenta: 70 días de detalle de llamadas de los anuncios (estado, duración, hora y campaña; nunca el prefijo de quien llama) y 30 de envíos de formularios de Google (solo fecha y campaña; nunca sus campos). Las dos consultas [sin probar en v26] van aisladas: si Google rechaza una, su error literal queda guardado y su parte dice «sin comprobar». Los leads del CRM NO se descargan aquí: se leen del núcleo (client_leads y client_connections, que llena la conexión con GoHighLevel de la ficha del cliente); el SEO no se toca. Las cuentas simuladas usan leads, llamadas y páginas simuladas (nunca el CRM real).',
    status: 'built',
    file: 'lib/ads/signals.ts',
    when: 'Cada 24 h por cuenta (y en la descarga completa del modo simulado); al terminar encola la evaluación. Los leads del CRM, en cada evaluación.',
    ai: 'Nada.',
    code: '2 operaciones por cuenta y día (lib/ads/signal-queries.ts). Guardado en ads_audit_data con los tipos «senal_llamadas» y «senal_formularios» (sin tocar su esquema). Salud del CRM: «caído» si la conexión dio error, «atrasado» con más de 2 días sin descargar; el primer día con datos es el de la conexión menos 35 días (antes no es «cero», es «sin dato»).',
    tables: ['ads_audit_data', 'client_leads', 'client_connections']
  },
  {
    id: 'ads-senales-reglas',
    lane: 'Vigilar',
    name: 'Reglas del paso 5: el lead que no llega, llamadas y lanzamientos',
    description:
      '«lead_no_llega» (5): latido de leads de TODOS los canales en el CRM (MED-17) con la binomial negativa día a día frente a sus 8 semanas, con la esperanza de cada día de la semana (un negocio sin leads en fin de semana no hace raro un domingo a cero ni infla la dispersión; mejora D1); si Google Ads sí contó formularios esos días, la entrega está rota (firma b, interrupción); si tampoco, el formulario o la web (firma c). Si el latido está bien, conciliación de 7 días de formularios de Google Ads frente a leads de anuncios de Google en el CRM con la proporción de sus 8 semanas (MED-02, prueba de recuento). «llamadas» (7): acción de llamada a cero con los clics de siempre y formularios normales (LLA-03: número de seguimiento; binomial negativa día a día con la k de partida si hay pocos datos, mejora D1) y más del 25 % de llamadas perdidas en 14 días con sus franjas (LLA-01 y NEG-03). «lanzamiento» (14): campaña en sus primeros 14 días con menos de 50 impresiones o con 2 × el CPL de referencia gastado sin lead (EST-11). Sin CRM, sin detalle de llamadas o con el CRM atrasado: «sin comprobar» (MED-00).',
    status: 'built',
    file: 'lib/ads/signal-rules.ts',
    when: 'Dentro de cada evaluación (diarias: cuando las métricas traen datos nuevos o cambia el día).',
    ai: 'Nada (son cálculos).',
    code: 'La lista cerrada de 15 no crece: el paso 5 llena los huecos 5, 7 y 14 y amplía la 3, la 6 y la 12. Durante un cierre del cliente, parada, medición, leads, llamadas y lanzamiento dicen «sin comprobar» (silencio). Lo que no es aviso va al expediente: duración de las llamadas (MED-08), formularios de Google (MED-13), leads de campañas que no son de la cuenta (EST-12) y respuesta al lead (los minutos hasta el primer contacto no se pueden medir con la conexión actual). Umbrales editables en Ajustes.',
    tables: ['ads_rule_runs', 'ads_findings']
  },
  {
    id: 'ads-cierres',
    lane: 'Decidir',
    name: 'Cierres del cliente (vacaciones, fiestas, baja)',
    description:
      'En la cuenta, «Apuntar un cierre»: del día al día, motivo y qué se hace con los anuncios (pausar, solo formulario o seguir). Desde 2 días antes hasta el último día, si sigue habiendo campañas activas y el plan es pausar, sale «cierre sin pausar» (hallazgo 6); en los 7 días siguientes, las que gastaban antes y siguen pausadas, «reactívalas». Mientras dura, las alarmas de esa cuenta callan. En modo simulado se siembra uno de ejemplo.',
    status: 'built',
    file: 'lib/ads/signals.ts',
    when: 'Al apuntarlo o quitarlo, y en cada evaluación.',
    ai: 'Nada.',
    code: 'Apuntar y quitar con «edit». Como mucho 3 meses; no se apuntan cierres ya terminados. Pausar y reactivar se hace a mano en Google Ads: la herramienta no cambia nada. Candidata al núcleo (calendario comercial del acuerdo, NEG-01).',
    tables: ['ads_closures']
  },
  {
    id: 'ads-casos-oro',
    lane: 'Decidir',
    name: 'Casos de oro (examen del motor)',
    description:
      'Incidentes con desenlace conocido para examinar al motor antes de enviar avisos (APR-06): desde un hallazgo, «Guardar como caso de oro» (acierto o falsa alarma, con la foto del hallazgo y el desenlace obligatorio); en Ajustes, «se escapó» (lo que el motor no vio y debía ver). Cada caso puede apuntar a uno de los 27 del examen de la investigación (4.8).',
    status: 'built',
    file: 'lib/ads/golden-labels.ts',
    when: 'Al guardarlos. El examen automático con ellos es un paso posterior.',
    ai: 'Nada.',
    code: 'Guardar con «edit». Un hallazgo, un caso (se actualiza, no se duplica). El desenlace es obligatorio: sin desenlace conocido no sirve para examinar.',
    tables: ['ads_golden_cases']
  },
  // --- Paso 6: diagnóstico con el porqué, en modo sombra (docs/ads/DISENO-TECNICO-ADS.md «Paso diagnostico») ---
  {
    id: 'ads-diagnostico-datos',
    lane: 'Descargar',
    name: 'Curva de madurez de las conversiones (5.4)',
    description:
      'Dentro del trabajo «ads.diagnostico», una vez por semana y cuenta: conversiones por acción y por tramo de retraso entre el clic y la conversión de los últimos 90 días (consulta aislada, campo sin verificar en v26). De ahí sale F(d), la parte de las conversiones ya registradas d días después del clic: los días con F < 0,85 no se puntúan y los demás se corrigen (observadas / F). Además se guarda la cuota de la parte superior (searchTopImpressionShare) con las métricas diarias.',
    status: 'built',
    file: 'lib/ads/diagnosis-queries.ts',
    when: 'Una vez por semana por cuenta (1 operación de lectura); si Google rechaza el campo, la curva queda «sin medir» y el diagnóstico lo dice.',
    ai: 'Nada.',
    code: 'Con menos de 30 conversiones la curva no se mide (se supone plana). En simulado, la acción importada de la MCC de la academia madura despacio.',
    tables: ['ads_conversion_lag', 'ads_daily_campaign']
  },
  {
    id: 'ads-diagnostico-motor',
    lane: 'Vigilar',
    name: 'Diagnóstico de caídas de leads o subidas de CPL, con su porqué (hallazgo 13, en sombra)',
    description:
      'Trabajo «ads.diagnostico» (toda la agencia a la vez, cada 2 h; solo rehace lo que no tiene diagnóstico de hoy). Detección (PRO-02, PRO-03): semana completa frente a 8 semanas por día de la semana, sin festivos, cierres, periodos especiales ni días ya marcados; leads con binomial negativa, CPL frente al gasto, clics con mediana y MAD y la caída de ayer; además, cambio relativo y leads o euros mínimos. Causa común (PRO-09): si muchas cuentas caen el mismo día, las causas propias pierden el contraste. Árbol (DIA-01): hechos duros (los hallazgos abiertos de las otras reglas) → ¿es real? (festivo, cierre, madurez) → medición (una acción que deja de contar) → cambios con filtro de peso (≥ 20 % del gasto, fecha ± 2 días), Smart Bidding (PUJ-01) y calendario de Google (DIA-05; el 17 ago 2026 nunca pasa de «posible», PUJ-03) → negocio del cliente (DIA-07) → descomposición (LMDI, aditiva con cero leads, solo el orden con < 30 conversiones) con cuota por presupuesto, competencia (CUO-05, como mucho confianza media), ranking frente a su línea base (CUO-03), demanda (CUO-07), CTR, CPC y conversión → ¿dónde? (campañas, mezcla frente a tasa, DIA-03) → confianza por fecha, magnitud y contraste. Salida: las cuatro líneas de 4.7, lo descartado, lo que no pudo mirar con cómo comprobarlo y el contexto (PUJ-01, PUJ-03, CUO-01, CUO-03, EST-10). En sombra se guarda en ads_diagnoses y no sale nada; con el interruptor, hallazgo 13 «caida_leads» por el ciclo de vida normal. Calibración semanal con 90 días de histórico: propone el umbral que cabe en el presupuesto de atención (lo aplica un administrador, APR-07).',
    status: 'built',
    file: 'lib/ads/diagnostics.ts',
    when: 'Cada 2 h (proceso de toda la agencia; se da de alta con la descarga), y con «Diagnosticar ahora». La calibración, una vez por semana.',
    ai: 'Nada: el código calcula y también redacta las cuatro líneas con plantillas (DIA-06 con IA queda para después, si las plantillas no bastan). Ningún texto recomienda prácticas obsoletas (APR-08, comprobado en las pruebas).',
    code: 'Motor puro en lib/ads/diagnosis.ts (27 casos de 4.8 en tests/ads-diagnostico.test.ts: 16 automáticos y 11 pendientes de CRM, llamadas y web). Calendario de Google (9.5), periodos especiales y lo obsoleto en lib/ads/diagnosis-calendar.ts. Umbrales editables en Ajustes (α, z, cambio mínimo, leads mínimos, peso de un cambio, avisos al día, causa común). Silencios de 7.3: periodo especial, causa de fuera y cambio propio de menos de 14 días van como «para que lo sepas»; cuenta en alta, sin avisar.',
    tables: ['ads_diagnoses', 'ads_diag_events', 'ads_conversion_lag', 'ads_findings', 'ads_rule_runs', 'ads_settings', 'ads_change_events', 'ads_campaign_status_daily', 'ads_daily_conversion']
  },
  {
    id: 'ads-diagnostico-pantalla',
    lane: 'Decidir',
    name: 'Pantallas «Diagnóstico en sombra» y «Hallazgo»',
    description:
      'Diagnóstico en sombra (Google Ads → banda en Hoy): lo que habría avisado en 28 días, días en sombra, avisos al día frente al tope, puntuados y acierto, si la sombra ya justifica encenderlo (14 días, 10 puntuados, 70 % de acierto), la calibración con su propuesta, el interruptor (admin) y el calendario del diagnóstico (cambios de Google de 9.5, festivos, cierres y negocio del cliente, que apunta el equipo). Hallazgo: cualquier hallazgo o diagnóstico con las cuatro líneas, la evidencia de cada causa (fecha, magnitud, contraste), los hechos duros citados, el reparto por factores, ¿dónde?, lo descartado, lo que no se pudo comprobar con cómo mirarlo, el contexto, los enlaces a Google Ads, las respuestas del hallazgo y la puntuación «acertado / no acertado / no sé».',
    status: 'built',
    file: 'lib/ads/diagnosis-views.ts',
    when: 'Al abrirlas y al pulsar los botones.',
    ai: 'Nada.',
    code: 'Ver con «view»; puntuar y apuntar en el calendario con «edit» («no acertado» pide qué era); encender, diagnosticar ahora y aplicar el umbral con «admin». Las puntuaciones no cambian umbrales (APR-07). Nada escribe en Google Ads.',
    tables: ['ads_diagnoses', 'ads_diagnosis_scores', 'ads_diag_events']
  },
  // --- fin paso 6 ---
  {
    id: 'ads-pantallas',
    lane: 'Ver',
    name: 'Pantallas: Hoy, Cartera, Cuenta y Ajustes',
    description:
      'Hoy (hoy «Mi día», en la columna de Brain; U6 del 29 nov; franja con el lenguaje del panel de la cuenta desde el 4 dic 2026): arriba el titular con lo urgente y, debajo, cuatro tarjetas: «Por hacer» (número y bandas, cada una con su ancla), «Salud de la cartera» (cuántas cuentas mal, sin comprobar, por vigilar y bien), «Últimos 7 días» (gasto, conversiones y CPL de toda la cartera frente a los 7 anteriores; las monedas no se suman y con días sin datos no se compara) y «Datos al día» (cuentas comprobadas, de cuándo son los datos y la cobertura plegada: «23 de 25 cuentas comprobadas · evaluado 09:12 · ver cuáles no»); sin selector de fechas (es una bandeja, no un periodo); luego las bandas en el orden en que se trabaja: urgente → vencido → por decidir (5 + 3 y «N más de menor prioridad») → tareas por aprobar → lotes de términos → esperando a terceros → en seguimiento; al final los últimos cambios y, solo para administración, lo técnico (cupo de la API, descarga, MCC y responsable técnico). Cada hallazgo (U8): tres respuestas a la vista («Ya está arreglado», «Lo arreglo yo», «Esperando al cliente…»), el resto en «Otra respuesta» con su explicación en texto («Encargar» se llama «Crear tarea…»: tarea en ClickUp para el equipo; la clave del motor no cambia), «caso de oro» solo en los cerrados y «Abrir Google Ads» con el número de cuenta para comprobar arriba (G4: lib/ads/links.ts es el único sitio que construye enlaces a Google Ads; sin verificar con una sesión real, no lleva parámetros de cuenta ni campaña). Presentación pura en lib/ads/hoy-cartera.ts. Cartera (panel desde el 4 dic 2026): arriba el selector de fechas común (de partida, últimos 30 días frente a los 30 anteriores); el «panel de la cartera» con la tira de cifras del periodo por moneda (gasto, conversiones, CPL, tasa de conversión, clics, CPC medio, CTR e impresiones, con mini gráfico diario) y tres tarjetas («Salud de las cuentas» con las que necesitan atención, «Qué cuentas han cambiado más» en conversiones, con enlace a su «¿por qué?», y «Ritmo del mes»); y la tabla, una fila por cuenta (salud, cliente y nivel; del periodo elegido: gasto, impresiones, clics, CTR, CPC medio, conversiones y CPL frente a objetivo o línea base, con fila de totales por moneda; estado de hoy: ritmo del mes, «Sale en», medición, hallazgos, auditoría, último cambio, revisiones), gris lo que no se pudo comprobar, ordenable; las cifras del periodo salen de dos consultas agrupadas para toda la cartera (lib/ads/cartera-periodo.ts; reglas puras en lib/ads/cartera-rules.ts) y las comparte la tarjeta de 7 días de Hoy; con buscador por cuenta, número o cliente, filtros «Con urgentes», «Revisión vencida», «Sin comprobar» y nivel, primera columna fija, y bajo el título «Datos cerrados hasta el … · última descarga …» (U9, U12). El resumen semanal casa cada cuenta por su identificador, no por el nombre (P3). Cuenta: en la cabecera «Abrir Google Ads» y el número copiable (salvo simuladas), y la frescura con la misma fuente y formato que Hoy; expediente mínimo y, desde el paso 5, «Después del clic» (leads del CRM frente a Google, formularios de las páginas, llamadas, formularios de Google, otra cuenta anunciando, respuesta al lead y cierres). Hoy cuenta en cuántas cuentas se comprobó lo de después del clic. Ajustes (admin): conexión, descarga, cuentas, avisos, umbrales y casos de oro; y Ajustes → Avisos y tareas (quién recibe cada aviso, por dónde, y las tareas). Hoy lleva además «Tareas por aprobar» y el filtro «lo mío». Los hallazgos urgentes y vencidos de cuentas reales salen también en «Para ti».',
    status: 'built',
    file: 'lib/ads/views.ts',
    when: 'Al abrirlas.',
    ai: 'Nada.',
    code: 'Sin llamadas a Google para pintarse (todo sale de lo guardado), salvo «Probar conexión» (1 operación). Las cifras en la moneda de cada cuenta, sin sumar monedas. Hoy reutiliza la carga común de bandeja, salud y cifras (`hoyScreenData`). Ads v2 D2: Resumen, Datos, Rendimiento, Cartera, la franja de Hoy y Por qué comparten `maturePeriod`: excluyen hoy y los dos últimos días cerrados, conservando el periodo solicitado y comparar=0. Cada cuenta resuelve también los meses con su día local (`carteraMaturity`). Sin días maduros no se consultan estadísticas ni se inventan ceros; los totales parciales indican cuentas pendientes, y no se dibuja una serie conjunta con rangos distintos. Cambios, calidad, páginas y horas operativas conservan su fecha propia. El resto de ventanas y productores sigue en migración; no acredita todo D2. Permisos: ver con «view».',
    tables: ['ads_accounts', 'ads_settings', 'ads_change_events', 'ads_findings', 'ads_rule_runs', 'ads_account_reviews']
  },
  // --- Ads v2 (23 dic 2026): secciones en la columna de Brain, modelo único de tarea y pantallas nuevas ---------------------------------------
  {
    id: 'ads-v2-tareas',
    lane: 'Ver',
    name: 'Ads v2: tareas, menú y pantallas por pregunta',
    description:
      'Google Ads es una entrada propia de la columna de Brain, con sus secciones debajo; dentro de una cuenta, una barra con su nombre y once pestañas (24 dic 2026: sin menú lateral ni tema propios). Mi día, Tarea, Cambios por revisar, Todas las cuentas, Búsquedas, Medición, Practicar, Equipo y Añadir una cuenta; y por cuenta: Resumen, Qué hacer, Por qué, Campañas, Búsquedas, Mes, Informe, Revisión y Objetivo. Los avisos se convierten en tareas: una por causa (también entre cuentas del mismo cliente), con su confianza (confirmado, probable, por comprobar), quién puede hacerla y las pruebas. Lo dudoso va aparte y no cuenta como tarea. Las direcciones antiguas llevan a la pantalla nueva con sus filtros. Desde el 24 dic 2026, el Resumen enseña aparte los días que aún no cuentan (hoy, con la hora de su lectura, y los 2 últimos), Mi día dice en una línea cómo va hoy la cartera, una cuenta recién añadida enseña el avance de su descarga, y una bajada (de la cartera o el aviso de caída) dice si hace un año también bajó.',
    status: 'built',
    file: 'lib/ads/tareas-v2.ts',
    when: 'Al abrir cualquier pantalla de Google Ads. Los contadores del menú se piden aparte (/api/ads/menu) y se refrescan cada 5 minutos.',
    ai: 'Nada.',
    code: 'Reglas puras: perfil por tipo de aviso, orden (medición, parado, ritmo, gasto sin resultado, ahorro) y agrupación por causa. Las pantallas y los contadores leen el mismo tablero (lib/ads/tareas-datos.ts). Provisionales hasta que Enric decida: reparto de niveles, mínimo de clics por familia y previsión del mes. Hoy es la suma de las horas ya guardadas (lib/ads/dias-frescos.ts), sin llamadas nuevas a Google. Hace un año = la misma comparación 364 días antes, solo con cobertura entera de los dos periodos y al menos 10 resultados de partida (lib/ads/ano-pasado.ts): anota, nunca cambia un aviso.',
    tables: ['ads_findings', 'ads_accounts', 'ads_finding_responses', 'ads_review_requests', 'ads_hourly_campaign', 'ads_daily_coverage', 'ads_daily_campaign']
  },
  // --- Lote 5C «Un solo idioma» (29 nov 2026) ---------------------------------------------------------------------------
  {
    id: 'ads-idioma',
    lane: 'Ver',
    name: 'Un solo idioma: glosario y formato comunes (lote 5C)',
    description:
      'Todas las pantallas del módulo hablan igual. lib/ads/glossary.ts: «hallazgo» para lo detectado, «aviso» solo para el Telegram interno, «mensaje al cliente» para lo que sale hacia fuera (siempre con una persona), «tarea» y «tarea propuesta» (ya no «encargo»), y dos carencias: «sin datos» (no hay) y «sin comprobar» (no se pudo mirar). Las respuestas a un hallazgo se llaman igual en el botón y en el historial («Crear tarea», «Falsa alarma»); las tarjetas «Para que lo sepas» llevan un solo botón, «Visto» (clave ya_lo_sabia), y la tarjeta dice si ya hay una tarea propuesta pendiente de aprobar. Riesgo en palabras (bajo, medio, alto), salud de las fuentes y semáforo con tilde, historial de cambios sin claves en crudo, las dos «sombras» de Hoy con nombre propio («Avisos apagados (modo sombra)» y «Diagnóstico de caídas: en pruebas») y «Palabras de esta pantalla» al pie de Hoy. lib/ads/format.ts: dinero, números, porcentajes, días y momentos en español (coma decimal, punto de millar, moneda de la cuenta; «—» solo cuando no hay dato) y la tendencia de 7 días en cifras. Sin códigos del catálogo (EST-01, R2, P10-P90…) a la vista: van en «Detalles técnicos». Cartera guarda filtros y orden en la URL y enseña ayer y la tendencia; las explicaciones, en un desplegable accesible en vez de solo al pasar el ratón.',
    status: 'built',
    file: 'lib/ads/glossary.ts',
    when: 'Al pintar cualquier pantalla del módulo.',
    ai: 'Nada.',
    code: 'Funciones puras sin servidor (también en componentes de cliente). Solo textos y formato: las claves que se guardan o se envían al servidor no cambian. Una prueba falla si una etiqueta centralizada lleva un código del catálogo (tests/ads-idioma.test.ts).',
    tables: []
  },
  // --- fin lote 5C ---
  // --- Paso 7: revisión, acuerdo de objetivos, cierre de mes, previsión e informe al cliente (29 nov 2026) -------------
  {
    id: 'ads-acuerdo',
    lane: 'Decidir',
    name: 'Acuerdo de objetivos por cliente (NEG-01)',
    description:
      'Pantalla «Acuerdo de objetivos» de la cuenta: resultado que compra el cliente, economía por servicio (ticket, margen, tasa de cierre del mismo tipo de lead, recurrencia, parte de los leads, capacidad), % del margen que acepta invertir, cuota de agencia (solo administradores), banda de presupuesto (mínimo, habitual, máximo), capacidad por semana, calendario comercial (cierres, picos, temporadas, servicios apagados), qué es un lead válido y quién lo marca, reglas del cliente, con quién y cuándo se pactó, y la calidad de cada dato («medido en CRM», «declarado por el cliente», «supuesto de sector»). Cada guardado es una versión nueva con su motivo. Disparadores de revisión: provisional de 90 días, 6 meses sin revisar, dos meses fuera de banda.',
    status: 'built',
    file: 'lib/ads/revision.ts',
    when: 'Al pactarlo o revisarlo con el cliente; los disparadores se miran al abrir la cuenta.',
    ai: 'Nada.',
    code: 'Fórmula 2.2 en lib/ads/revision-rules.ts (agreementCpl): valor del lead = ticket × margen × cierre × recurrencia (ponderado por servicio); CPL máximo = valor × % invertido − cuota por lead (cuota / leads al mes de 90 días). Nunca se escribe a mano. El acordado sustituye al provisional en Cartera, en el ritmo de gasto (regla 8) y en el lote de términos. Ver con «view»; guardar con «edit»; la cuota la cambia «admin». En simulado, acuerdos de muestra que no se guardan.',
    tables: ['ads_goals', 'ads_clients']
  },
  {
    id: 'ads-revision-mes',
    lane: 'Vigilar',
    name: 'Cierre de mes, previsión y registro de valor (INF-07, PLAN-01, ESC-05, AGE-04)',
    description:
      'Una vez al día (tarea del planificador «google ads», desde las 07:00 de Madrid): cifras del mes natural hasta el último día maduro de la cuenta. Sin días maduros, cifras pendientes; mes terminado y mes maduro no son lo mismo. Cierre definitivo, borrador automático del informe y puntuación de previsión esperan madurez y cobertura descargada completas. Conserva proyección, propuesta de presupuestos diarios, registro de valor y previsiones reconstruidas de los seis meses anteriores marcadas como tales. Riesgo de baja (AGE-02) con señales sencillas.',
    status: 'built',
    file: 'lib/ads/revision-rules.ts',
    when: 'Cada día a partir de las 07:00 de Madrid (y con «Recalcular ahora» en la pantalla del mes). Un mes «cerrado» por una persona ya no se recalcula.',
    ai: 'Nada: todo es código. Previsión: binomial negativa con la tasa leads/gasto de 90 días (sin los 7 últimos), el índice estacional propio (mismo mes de años anteriores frente a los 12 meses de alrededor, acotado 0,6-1,6) y la parte del mes que el cliente atiende; dispersión con la variación mensual (k = 2 si hay menos de 3 meses). Sin 5 conversiones de base, no hay cifra.',
    code: 'Registro de valor con regla de honestidad: «gasto expuesto» solo de hallazgos que son hechos (página caída, medición rota, cuenta parada…); términos excluidos como rango «0 a X, no concluyente». La propuesta de presupuestos reparte lo pactado entre los presupuestos activos sobre los días que el cliente atiende, sin compensar la desviación. Sin red ni operaciones de Google.',
    tables: ['ads_month_closes', 'ads_forecasts', 'ads_daily_campaign', 'ads_daily_coverage', 'ads_budgets', 'ads_term_proposals', 'ads_audit_items', 'ads_time_log']
  },
  {
    id: 'ads-revision-informe',
    lane: 'Avisar',
    name: 'Informe mensual al cliente, aviso proactivo y ficha de reunión (INF-03, INF-04, INF-08)',
    description:
      'Pantalla «Mes e informe» de la cuenta: el informe del mes en una página y seis bloques (objetivo pactado frente a resultado; contactos sin marca aparte de los de marca y «automático sin desglose» de Performance Max y AI Max; qué hicimos y qué efecto tuvo; qué vimos fuera de los anuncios; previsión del mes próximo con el error de la anterior; lo que necesitamos de ti). Es un borrador: se edita, se copia y «Pasar a aprobación» lo crea en las comunicaciones del cliente con aprobación forzada (lo aprueba una persona en «Para ti»); la herramienta no envía nada sola. Desde el guion, el aviso al cliente de algo suyo roto (página caída, medición rota, cuenta sin servir) sigue el mismo camino. Ficha de reunión para copiar antes de cada llamada, con la respuesta sin jerga a «¿por qué han bajado los leads?».',
    status: 'built',
    file: 'lib/ads/revision-views.ts',
    when: 'El borrador automático se genera cuando el mes ha terminado, todos sus días han madurado y están descargados. No pisa lo editado ni lo que ya pasó a aprobación; el aviso y la ficha, al abrir la cuenta o el mes.',
    ai: 'Nada: textos por código. La redacción con IA no se ha puesto (decisión del paso 7: el código ya da las cifras y una persona revisa todo).',
    code: 'createClientMessage con forceApproval y clave única por intento. Ads registra report-message-guard mediante la capacidad común: tenant, vínculo, cliente, cuenta y mes se comprueban antes de aprobar y antes de enviar o reintentar, también desde Para ti y Telegram. La lectura de un fallo conserva la aprobación; guardar una corrección reabre el borrador y bloquea los siguientes intentos antiguos. Comparación de versión al guardar/vincular y recuperación de mensajes duplicados sin reutilizar otro texto. Sin contacto no crea nada; cuentas simuladas: solo copiar. Nunca cuota ni CTR en el informe.',
    tables: ['ads_client_reports', 'ads_client_pendings', 'client_messages', 'client_contacts']
  },
  {
    id: 'ads-revision-guion',
    lane: 'Decidir',
    name: 'Guion de revisión de 7 puntos y resumen de la semana (INF-02)',
    description:
      'En la cuenta, el expediente como documento de traspaso: 1 medición, 2 ritmo de gasto y CPL frente a objetivo (con la previsión del mes), 3 qué cambió desde la última revisión, 4 auditoría (paso 3), 5 dónde hay margen (campañas limitadas por presupuesto con CPL dentro del objetivo, con la puerta de medición y capacidad; los escenarios llegan en el paso 10), 6 qué se espera de terceros (pendientes del cliente con fecha y hallazgos esperando a cliente o encargados) y 7 cerrar con nota, minutos y próxima fecha, con el semáforo de riesgo de baja. En Cartera, el resumen de la semana: solo las cuentas con algo que decir; el mismo resumen entra en el informe semanal de Operaciones (registerReportSection, nunca con datos simulados). Ficha y navegación (lote 4B, 29 nov: U7, U12, U14, U16, U17): la ficha de la cuenta («Resumen») va en el orden del día de la revisión: cifras, hallazgos abiertos, acuerdo, 1-3, 4 auditoría, un solo 5 (margen del guion y los 3 primeros de la planificación), después del clic, 6-7; índice fijo con anclas; «Reglas» y «Línea de tiempo» plegadas; bajo el título, «datos completos hasta» y «última descarga». Pestañas del módulo (Hoy · Cartera · Leads · Aprendizaje · Ajustes solo admin) y de la cuenta (Resumen · Términos · Planificación · Mes e informe · Acuerdo), con esqueleto de carga y error con «Reintentar».',
    status: 'built',
    file: 'lib/ads/revision-views.ts',
    when: 'Al abrir la cuenta o Cartera; el resumen semanal, con el informe semanal de Operaciones.',
    ai: 'Nada.',
    code: 'Ads v2 D2: guion con métricas de 7/30 días maduros y cuota del mismo intervalo; diagnóstico mensual compara dos ventanas maduras de 30 días. Mes/Informe usa madurez y cobertura del mes natural; el resumen de semana calendario sigue pendiente de migración. Pendientes del cliente (7.7) en su tabla; minutos por cuenta con «Marcar revisada» o «Registrar» (horas por cuenta, AGE-01). U14: «Marcar revisada» (casilla marcada por defecto) da también por leídas la auditoría vigente y la revisión de planificación abierta si no lo estaban (markReadOnReview); las ya leídas conservan quién y cuándo. Permisos: ver con «view»; anotar, cerrar, registrar y pasar a aprobación con «edit».',
    tables: ['ads_client_pendings', 'ads_time_log', 'ads_account_reviews', 'ads_campaign_status_daily', 'ads_change_events', 'ads_audits', 'ads_plan_reviews']
  },
  // --- Escritura acotada (paquete C, 29 nov 2026; diseño «Paso escritura») ---------------------------------------------
  {
    id: 'ads-escritura-cliente',
    lane: 'Escribir',
    name: 'Escritura acotada: solo con confirmación humana (plan, billete y prueba)',
    description:
      'Desde el 30 nov 2026, Enric: «ningún cambio en Google Ads sin confirmación previa; la IA nunca; de momento solo humanos modifican». Cada escritura va en dos pasos de la MISMA persona: «Preparar…» (el servidor lee lo de ahora, pasa todas las barreras, arma las operaciones exactas y las guarda como plan de 10 min; la pantalla lo enseña en palabras) y «Confirmar» (vuelve a pasar las barreras rehaciendo el plan: si saldría distinto, no escribe; si sale igual, gasta un billete de un solo uso y ejecuta LO GUARDADO). Sin billete, `googleAds:mutate` no sale: se bloquea, queda en el registro de errores y avisa a Enric. La lista blanca sigue (listas «[Kijutech] Negativas», sus negativas y pausar o reanudar una campaña). Con «Conectar con Google» escribe con ese mismo permiso; sin él, con la cuenta de servicio de escritura de «Avanzado». Todo apagado por defecto; interruptores, personas que pueden confirmar y cuentas solo los cambia el superadministrador. Cada escritura queda en el registro con quién la confirmó y el billete.',
    status: 'built',
    file: 'lib/ads/write-rules.ts',
    when: 'Al preparar y al confirmar cada escritura (negativas, deshacer, pausa y reanudación). Ads v2: solo responsable con permiso admin o superior, comprobado de nuevo en cada petición; las operaciones que exigen users conservan ese requisito.',
    ai: 'Nada: la IA no puede crear planes ni billetes (barrera estática: ni lib/ai, ni lib/agentes, ni lib/operaciones, ni lib/core, ni el planificador, ni los avisos, ni el bot llegan a lib/ads/writes.ts, write-actions.ts ni write-confirm.ts).',
    code: 'write-confirm.ts (createWritePlan: solo lo importa write-actions.ts); write-ticket.ts (consumeConfirmation: UPDATE atómico por cuenta, huella sha256 de las operaciones, sin caducar y sin gastar; solo lo llama client.ts); client.ts (consumeWriteTicket fabrica la prueba: clase privada registrada en un WeakSet, vale para una validación y UNA escritura real de esa cuenta y esas operaciones; se gasta antes y fuera de los reintentos); checkMutateOperations (lista blanca); runMutate (partialFailure falso, cupo por operación, sin reintento si no se sabe si se aplicó → «incierta»); una escritura en marcha por cuenta y carril; «enviando» de más de 10 min pasa a «incierta». En simulado se exige igual y nunca sale a internet.',
    tables: ['ads_write_settings', 'ads_write_accounts', 'ads_write_log', 'ads_write_confirmations', 'ads_api_usage']
  },
  {
    id: 'ads-escritura-negativas',
    lane: 'Escribir',
    name: 'Negativas aprobadas y deshacer, con confirmación (decisión 9)',
    description:
      'En el lote de términos, «Preparar … para Google Ads» las negativas aprobadas de UNA cuenta: se enseña campaña por campaña qué se va a escribir y solo se escribe al «Confirmar» (desde el 30 nov). En el servidor: persona en la lista de quienes pueden escribir, todas aprobadas por una persona hace ≤ 14 días y de un lote abierto, ninguna toca un término protegido (lista «protegidos», marca, cualquier término con conversiones, palabras clave activas leídas en vivo), solo campañas de Búsqueda, listas de la herramienta intactas y ≥ 5 plazas libres de listas. «Deshacer» quita exactamente lo que creó (lo que siga existiendo) y la propuesta queda «sacada». El cierre por historial ignora lo que hizo la herramienta.',
    status: 'built',
    file: 'lib/ads/writes.ts',
    when: 'Al pulsar «Preparar…» o «Deshacer…» en el lote de términos, y después «Confirmar».',
    ai: 'Nada (la IA solo propuso; aprobó una persona y otra confirma la escritura).',
    code: 'planNegatives / planUndo y executeConfirmed (writes.ts); negativeConflicts y checkApplyRequest (write-rules.ts); lecturas en vivo de write-queries.ts. Mejoras D7 y D8: solo riesgo R1; las R2 (frases que a veces venden, cola larga del juez, fragmentos) se rechazan en el servidor y la pantalla las manda a la lista para pegar. Desde el 13 dic (modelo operativo, M1 tanda 2), lo escrito en una cuenta real queda «pendiente de verificar» en la cabina del piloto de Ads (recordExecution, tipo ads.negativas), con sus comprobaciones y el enlace a Deshacer.',
    tables: ['ads_write_log', 'ads_write_lists', 'ads_term_proposals', 'ads_term_batches']
  },
  {
    id: 'ads-negativas-tarjeta',
    lane: 'Escribir',
    name: 'Negativas seguras como tarjeta del piloto (modelo operativo M1)',
    description:
      'Las negativas seguras de cada lote abierto (riesgo R1, de campaña, sin decidir) llegan como una tarjeta a Mi cabina del piloto de Ads y a Para ti: cuánto han gastado sin ventas, cuáles son, el resultado esperado y cómo se medirá. «Aprobar las negativas», tras la pregunta de comprobación, las aprueba en el lote como en Términos; la escritura sigue en Términos con su confirmación o se pegan a mano. Descartar las saca del lote con el motivo.',
    status: 'built',
    file: 'lib/ads/approval-source.ts',
    when: 'Al abrir Mi cabina o Para ti (se lee del lote al momento).',
    ai: 'Nada en la tarjeta: es una plantilla con los datos del lote (lo que propuso la IA ya está en el lote).',
    code: 'pendingSafeNegatives (term-store.ts), adsNegativesCard (action-card.ts) y la fuente «ads.negativas» (approval-source.ts): solo desde el panel, por una persona y con la pregunta superada (nunca Telegram ni plazo vencido); aprobar y descartar usan decideProposals. Nunca escribe en Google Ads.',
    tables: ['ads_term_proposals', 'ads_term_batches']
  },
  {
    id: 'ads-escritura-pausa',
    lane: 'Escribir',
    name: 'Pausa de emergencia por página caída: la herramienta SOLO PROPONE (decisión 10a)',
    description:
      'Tarea del planificador «ads pausa de emergencia» (cada 5 min). Desde el 30 nov 2026 solo propone, nunca escribe: crea una PROPUESTA de pausar una campaña cuando todas sus URL con gasto y todas sus URL finales vigentes (leídas en vivo) están caídas y confirmadas dos veces, otra petición ahora mismo y una sonda como navegador lo confirman (sin firmas de cortafuegos), gastó ayer u hoy, nuestro rastreador está sano y la campaña está activa; avisa por Telegram con un ENLACE al panel (nunca un botón que ejecute). En Ajustes → Escrituras, una persona de la lista pulsa «Pausar campaña…», ve el plan (se comprueba otra vez que la página sigue caída) y confirma. Cuando la página vuelve (dos comprobaciones buenas y otra en el momento, nadie más tocó la campaña) propone reanudar; también se confirma a mano. Las pausas activas que dejó la versión anterior pasan a propuesta de reanudar. Se pide la dirección sin marcas de Google; una no comprobable no cuenta ni como caída ni como recuperada. Una propuesta de pausar caduca si deja de constar que todas las páginas siguen caídas o a las 24 h. Coste aceptado: una página caída de madrugada sigue gastando hasta que alguien confirme. Además vigila los cambios hechos por la API con el correo conectado que la herramienta no tiene en su registro (aviso, no alarma).',
    status: 'built',
    file: 'lib/ads/pause-proposals.ts',
    when: 'Tarea del planificador «ads pausa de emergencia», cada 5 min (líder): solo propone. La pausa y la reanudación, cuando una persona confirma.',
    ai: 'Nada.',
    code: 'proposeEmergencyPauses (pause-proposals.ts, no importa nada que escriba); pausePlan, currentUrlsAllDown, probeVerdict, trackerHealthy, nextOkChecks, otherAuthor (nuestro = mismo correo Y por la API) y resumeVerdict (write-rules.ts); planPause / planResume y executeConfirmed (writes.ts). La migración 0098 apagó el interruptor para que volver al código anterior no pause solo. Nunca propone pausar por otra causa (gasto, rechazos o conversiones).',
    tables: ['ads_pause_proposals', 'ads_emergency_pauses', 'ads_write_log', 'ads_landing_urls', 'ads_change_events']
  },
  {
    id: 'ads-escritura-tope-mcc',
    lane: 'Escribir',
    name: 'Tope de gasto en la MCC (decisión 10b, script de Google Ads)',
    description:
      'Script de Google Ads que instala Enric A MANO en la MCC (la herramienta no lo instala ni lo ejecuta; M4 de la auditoría del 30 nov): cada hora, si el gasto de hoy de una cuenta supera su tope en euros, pausa sus campañas activas, les pone la etiqueta «Kijutech tope de gasto», envía un correo y no reanuda nunca solo. Viene en MODO_PRUEBA. Funciona aunque la herramienta esté caída. Instrucciones en docs/ads/SCRIPT-TOPE-GASTO.md.',
    status: 'built',
    file: 'scripts/google-ads/tope-gasto-mcc.js',
    when: 'Cada hora, dentro de Google Ads (cuando Enric lo instale).',
    ai: 'Nada.',
    code: 'Topes en una constante o en una hoja de la agencia (sin secretos); mínimo 5 €; solo cuentas EUR con tope.',
    tables: []
  },
  // --- Paso leads (paquete D; pasos 0b, 8 y 9; 29 nov 2026; diseño «Paso leads» con la auditoría Opus) -------------------
  {
    id: 'ads-leads-interruptores',
    lane: 'Conectar',
    name: 'Leads: interruptores (consulta legal, cliente autorizado, sector sensible)',
    description:
      'Todo el paquete D está apagado por defecto. «Consulta legal hecha» (cuenta, solo super_admin, con nota de la asesoría) y «cliente autorizado» (por cliente, admin, con nota del contrato de encargo) abren la lista semanal y la calidad del lead. El enlace lead ↔ clic exige además sector «no sensible» expreso (sin revisar = sensible) o el permiso aparte de un super_admin tras la asesoría. Retirar la autorización borra los datos del cliente a los 30 días salvo nota. La credencial de la Data Manager API es una cuenta de servicio aparte (cifrada).',
    status: 'built',
    file: 'lib/ads/lead-rules.ts',
    when: 'En cada lectura, sumidero, trabajo y acción (una sola regla, leadGate).',
    ai: 'Nada.',
    code: 'leadGate decide captura, lista, calidad y subida con el motivo de cada «no». suggestSensitive sugiere «sensible» por el tipo de negocio o el sector de la ficha; lo decide una persona.',
    tables: ['ads_lead_settings', 'ads_lead_clients', 'clients']
  },
  {
    id: 'ads-leads-captura',
    lane: 'Descargar',
    name: 'Captura del identificador de clic (0b, MED-05, MED-15)',
    description:
      'Script para la web o el embudo del cliente (se copia desde la guía; no se sirve desde la herramienta): guarda gclid, gbraid y wbraid solo con consentimiento publicitario («consent update» de Google o el banner), y los pone con la hora del clic y el consentimiento en los formularios elegidos y en los iframes de GoHighLevel. El núcleo, al descargar los leads de GoHighLevel, NO guarda el identificador: lo pasa al sumidero de Ads (registerLeadSink), que lo descarta si el cliente no está autorizado. MED-05: % de leads de Google sin identificador en 30 días (> 20 % = fuga). MED-15: las 5 landings con más gasto (sin marcas de Google; las no comprobables se dicen y no se piden), pedidas con un identificador de prueba siguiendo redirecciones, y la prueba de instalación con el código del cliente.',
    status: 'built',
    file: 'lib/ads/lead-capture-script.ts',
    when: 'El sumidero, en cada descarga de leads del núcleo (cada 24 h); MED-15, los lunes en «ads.leads» y con «Comprobar ahora».',
    ai: 'Nada.',
    code: 'Identificadores solo con consentimiento concedido; sin consentimiento se guarda la campaña y «había identificador». Si el sumidero falla, el núcleo no avanza la fecha y se los vuelve a pasar (idempotente por lead). MED-15 usa el rastreador seguro del núcleo (sin red en simulado).',
    tables: ['ads_lead_links', 'ads_lead_clients', 'client_leads', 'ads_landing_urls']
  },
  {
    id: 'ads-leads-lista',
    lane: 'Decidir',
    name: 'Lista semanal «¿cuáles eran buenos?» (NEG-05)',
    description:
      'Los lunes, un borrador por cliente autorizado con la lista encendida: los contactos de la semana anterior (fecha, hora, formulario y página; como mucho 25). Una persona lo revisa y pulsa «Enviar» (se entrega a Comunicaciones con la política de aprobación del cliente) o lo copia para WhatsApp («Copiado»). La respuesta del cliente se une sola (oyente de respuestas del núcleo) y el código propone qué números eran buenos, malos, venta o fuera de zona; una persona confirma las marcas: «Guardar marcas» (la lista sigue abierta y lo guardado vuelve al abrirla) o «Cerrar la lista (quedan N sin marcar)» (lote 6A, U22). «Descartar» pide confirmación. «Bueno» = válido. El texto de la respuesta se borra a los 30 días.',
    status: 'built',
    file: 'lib/ads/lead-store.ts',
    when: 'Borrador: lunes, en «ads.leads» (o «Preparar»). Envío y marcas: cuando una persona pulsa.',
    ai: 'Nada (la propuesta de marcas es código y la confirma una persona).',
    code: 'La herramienta nunca envía la lista sola. Sin contacto que reciba «preguntas», no se crea el mensaje y se dice.',
    tables: ['ads_lead_lists', 'ads_lead_links', 'client_messages']
  },
  {
    id: 'ads-leads-calidad',
    lane: 'Vigilar',
    name: 'Calidad del lead (LEAD-01..06, LEAD-08, NEG-04, NEG-06)',
    description:
      'Por cliente, 90 días: coste por lead cualificado por campaña en tres grupos (no marca · marca · automático sin desglose), «barata pero no cierra» (probabilidad a posteriori > 0,8 de cualificar por debajo del 60 % del resto de la cuenta), spam por franja horaria de Madrid, valor de cada etapa, escalera de qué optimizar, fuera de zona > 10 %, calidad por vía, tasa de cierre por trimestre y el árbitro: formularios recibidos por todas las vías frente a conversiones de formulario de Google (3 meses frente a 3). Sin marcar al menos el 60 % de los leads, no se calculan tasas. El coste combinado con la cuota, solo administradores.',
    status: 'built',
    file: 'lib/ads/lead-views.ts',
    when: 'Al abrir la página de leads del cliente. En simulado, una demostración con datos inventados.',
    ai: 'Nada: contar y dividir.',
    code: 'Cálculos puros en lib/ads/lead-rules.ts; demostración en lib/ads/lead-sim.ts. Es evidencia en pantalla: la lista cerrada de hallazgos no crece.',
    tables: ['ads_lead_links', 'client_leads', 'ads_daily_campaign', 'ads_daily_conversion', 'ads_conversion_actions']
  },
  {
    id: 'ads-leads-saneamiento',
    lane: 'Decidir',
    name: 'Saneamiento de la medición por tandas (paso 8)',
    description:
      'Detecta con lo descargado (28 días) doble conteo (dos principales con correlación > 0,9 y cociente 0,8-1,25), conversiones ≈ clics, demasiadas principales y WhatsApp o clic de teléfono como única señal (MED-04, MED-09). Plan: 2-3 cuentas por semana por nivel y gasto, una acción cada vez, con dos recetas («degradar» y «sustituir»: la nueva entra como secundaria y solo después se cambia). Antes de un cambio que hace caer el informe, un aviso al cliente que envía una persona; «aviso enviado» sale del estado real del mensaje. Después, series en paralelo 4-6 semanas. Tareas fijas: consentimiento (MED-07) y prueba de punta a punta (MED-11).',
    status: 'built',
    file: 'lib/ads/lead-measure.ts',
    when: 'Cada día en «ads.leads» y con «Recalcular el plan».',
    ai: 'Nada.',
    code: 'No cambia nada en Google Ads. No usa datos personales: corre aunque los leads estén apagados. Lo descartado no se vuelve a proponer en 90 días.',
    tables: ['ads_measurement_plan', 'ads_conversion_actions', 'ads_daily_conversion', 'ads_daily_campaign', 'client_messages']
  },
  {
    id: 'ads-leads-subida',
    lane: 'Vigilar',
    name: 'Subida de leads cualificados y ventas a Google (paso 9, MED-10)',
    description:
      'Trabajo «ads.leads»: solo clientes con todo encendido (consulta legal, autorizado, «no sensible» expreso, subida encendida por un super_admin, credencial aparte, cuenta y acción válidas, y GoHighLevel sin subir a la misma acción). Solo leads cualificados o ventas marcados hace ≥ 24 h, con identificador de Google y consentimiento concedido, dentro de la ventana de la acción contada desde el clic. Validación fila a fila, filtro de spam, una cuenta y una acción por lote, transactionId determinista, primera vez en validateOnly, nada desconocido se reenvía. La acción debe ser de subida, de esa cuenta y secundaria hasta confirmar «pasar a principal». Conciliación diaria: enviadas frente a contadas (< 85 % o > 115 %).',
    status: 'built',
    file: 'lib/ads/lead-upload.ts',
    when: 'Cada 24 h en «ads.leads» y con «Subir ahora» (admin).',
    ai: 'Nada.',
    code: 'Cliente de la Data Manager API en lib/ads/datamanager.ts (único con esa dirección; barrera en las pruebas); sin correo ni teléfono; sin cuerpos en los registros; en simulado, sin red. API sin probar: forma de la petición según la documentación.',
    tables: ['ads_lead_uploads', 'ads_lead_reconciliations', 'ads_lead_links', 'ads_lead_clients', 'ads_conversion_actions', 'ads_daily_conversion']
  },
  {
    id: 'ads-leads-pantallas',
    lane: 'Ver',
    name: 'Pantallas: Leads y medición, leads del cliente y guía',
    description:
      'Leads y medición (Google Ads → Leads y medición): arriba una línea con el estado de la consulta legal, los clientes (autorización, sector, captura, fuga, si los leads del CRM están al día, lista y subida) y el plan de saneamiento; la consulta legal, la credencial y los valores, plegados en «Configuración (administración)» (lote 6A, U28); demostración y aviso «SIMULADO» en modo simulado. Cada mensaje sale junto a su botón (U15) y el motivo se pide junto al botón que lo necesita (U23). «Leads del CRM» dice «Datos del 12 nov: pueden faltar leads» si la descarga de GoHighLevel va atrasada o falla (U32). Leads del cliente: interruptores, captura y prueba de instalación, listas semanales, leads de 90 días con sus marcas y supresión, calidad y subida (admin); desde ADS-17 (en curso), además, el reparto de formularios de GoHighLevel (paso «ads-ghl-formularios») y las cohortes del CRM («ads-cohortes-crm»). Guía: el script para copiar, cómo marcar los formularios, el sufijo de URL final y la comprobación.',
    status: 'built',
    file: 'app/(dashboard)/dashboard/ads/leads/page.tsx',
    when: 'Al abrirlas y al pulsar los botones.',
    ai: 'Nada.',
    code: 'Ver con «view»; lista, marcas y plan con «edit»; autorización, sector, supresión y configuración con «admin»; consulta legal, credencial, sector sensible con captura y encender la subida con «users» (super_admin). El trabajo diario es «ads.leads». Los identificadores nunca llegan al navegador.',
    tables: ['ads_lead_clients', 'ads_lead_links', 'ads_lead_lists', 'ads_measurement_plan', 'ads_lead_uploads']
  },
  // --- Mejora D2 (29 nov 2026): consultas dudosas aisladas y sonda de compatibilidad ---
  {
    id: 'ads-consultas-aisladas',
    lane: 'Descargar',
    name: 'Campos dudosos de la campaña, en consultas aparte (mejora D2)',
    description:
      'La consulta de campañas y la foto de estado solo llevan campos seguros. Las fechas de inicio y fin, los cuatro objetivos de puja anidados y el estado de Smart Bidding van en tres consultas aisladas: si Google no reconoce un campo, solo falta ese dato y las fuentes «estructura» y «métricas» siguen sanas (antes, un nombre mal tumbaba 10 de las 11 reglas). Las fechas tienen dos variantes (start_date y start_date_time): si la primera da «campo no reconocido», se prueba la segunda.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Dentro de «ads.estructura» (fechas y objetivos) y de «ads.sincronizar» (Smart Bidding).',
    ai: 'Nada.',
    code: 'Si fallan las fechas, cada campaña guarda el error literal y se mantienen las últimas fechas guardadas; la regla de lanzamiento dice «sin comprobar» con el error. Si fallan los objetivos, se mantiene el último guardado; si falla Smart Bidding, la foto del día va sin él. El cupo agotado sí corta, como siempre. Primero se prueba la variante de fechas que pasó en la sonda. 2-3 operaciones más por cuenta y día.',
    tables: ['ads_campaigns', 'ads_campaign_status_daily', 'ads_sync_state']
  },
  {
    id: 'ads-sonda-compatibilidad',
    lane: 'Conectar',
    name: 'Sonda de compatibilidad de las consultas (mejora D2)',
    description:
      'Cada consulta GAQL de la herramienta (descarga diaria, auditoría, términos, llamadas y formularios, planificación, diagnóstico y lecturas de la escritura) con LIMIT 1 contra una cuenta: qué pasa, qué falla con el error literal de Google y qué deja sin comprobar. La tabla está en Google Ads → Ajustes → «Compatibilidad de las consultas». Solo lectura.',
    status: 'built',
    file: 'lib/ads/compat.ts',
    when: 'Trabajo propio «ads.sonda» (lote 3A, 600 s, un intento): se encola al descubrir la primera cuenta (o al cambiar la versión de la API o el modo, o si la anterior quedó incompleta) y con «Pasar la sonda» en Ajustes (admin).',
    ai: 'Nada.',
    code: 'Unas 65 operaciones del cupo, clase «fondo»; el cupo agotado la deja «incompleta». Progreso guardado cada 10 consultas: la siguiente sigue desde donde se quedó (misma versión, modo y cuentas, en 24 h). Dos cuentas: la de más gasto en Búsqueda y la de más gasto en Performance Max (o las dos que se elijan en Ajustes, lote 3.5: el día 0 aún no hay gasto guardado), que solo repite lo que pasó sin filas («pasa con datos» frente a «pasa, sin filas: lectura sin probar»). La lista sale de un registro con una entrada por cada clave de consulta: una consulta nueva sin su entrada no compila. Con «SIM» responde el simulador, que «no reconoce» campaign.start_date a propósito para ejercitar la rama de error y la variante de respaldo.',
    tables: ['ads_settings', 'ads_api_usage']
  },
  // --- Lote 3A «Cupo y descarga» (29 nov 2026): clases de cupo y repaso de conversiones tardías ---
  {
    id: 'ads-cupo-clases',
    lane: 'Conectar',
    name: 'Cupo por clases: la vigilancia de la mañana nunca se queda ciega (lote 3A)',
    description:
      'El día del cupo de Google acaba a las 09:00 de Madrid (08:00 unas semanas al año), justo después de la descarga de la mañana. Cada consulta tiene su clase con su techo sobre el tope propio: de fondo (histórico antiguo, sonda, «Repetir») hasta el 60 %, diaria (estructura, auditoría, términos, señales, planificación, diagnóstico, repaso) hasta el 85 %, vigilancia (latido, métricas, cambios, lista de cuentas y lecturas de la escritura) hasta el 100 %. Ajustes enseña lo gastado por clase y tipo de trabajo, lo aplazado y la previsión del día. Con la conexión real, las cuentas nuevas llegan sin seguir y al activarlas se avisa de lo que cuestan.',
    status: 'built',
    file: 'lib/ads/quota.ts',
    when: 'En cada consulta a Google Ads (cliente) y al abrir Ajustes.',
    ai: 'Nada.',
    code: 'Una sola sentencia suma la operación al total y a su clase y tipo solo si cabe (un rechazo no cuenta; se anota como aplazada). El histórico antiguo tiene además su tope por día. Cada petición tiene su tiempo máximo (2 min) aunque el trabajo pase su señal. La auditoría, los términos, las señales, la planificación y el repaso arrancan por primera vez en las 3 horas que siguen al reinicio del cupo (09:15-12:15). Las cifras de consumo por cuenta son estimaciones del plan; lo medido está al lado.',
    tables: ['ads_api_usage', 'ads_settings', 'ads_accounts']
  },
  {
    id: 'ads-repaso',
    lane: 'Descargar',
    name: 'Repaso de conversiones tardías (lote 3A)',
    description:
      'Trabajo semanal «ads.repaso» por cuenta: vuelve a pedir los días −45 a −11 y, una vez al mes, −90 a −46. Google atribuye la conversión al día del clic y la sigue corrigiendo (y las subidas del CRM llegan días después): sin esto, el cierre de mes y el CPL de 30 días quedarían por debajo de Google Ads.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Cada 7 días por cuenta; la primera vez, en la ventana que sigue al reinicio del cupo.',
    ai: 'Nada.',
    code: '3 operaciones por tramo, clase «diaria». Guarda en el cursor de «métricas» cuánto cambiaron conversiones y coste en cada tramo (para saber si hay que alargar la ventana). No toca la salud de la fuente; el cupo agotado lo aplaza.',
    tables: ['ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_sync_state']
  },
  // --- Mejoras D9 y G3 (29 nov 2026): medición inflada y estado de Smart Bidding ---
  {
    id: 'ads-medicion-inflada',
    lane: 'Vigilar',
    name: 'Medición inflada dentro del hallazgo 12 (mejora D9)',
    description:
      'La otra mitad de la medición rota: conversiones de más (recuento «todas» en un lead, etiqueta que salta al recargar la página de gracias, dos acciones que cuentan el mismo envío). Es el mismo hallazgo 12 «medicion_rota», con su propia causa y la rama «inflada» en la evidencia; la lista de 15 no crece. La auditoría marca además «mal» una acción principal de lead que cuenta «todas»; en una compra «todas» es lo correcto y nunca se marca.',
    status: 'built',
    file: 'lib/ads/finding-rules.ts',
    when: 'Con la regla 12, una vez al día cuando llegan métricas nuevas; el control de la auditoría, con la auditoría.',
    ai: 'Nada (son cálculos).',
    code: 'Cola superior de la binomial negativa: conversiones de los últimos 7 días (por fecha de conversión) frente a sus clics por la tasa de las 8 semanas previas, con la k de la medición rota. Tasa mínima: el doble sin segunda señal y 1,5 veces con ella (recuento «todas», más conversiones que clics en un día, acción de conversión cambiada o el CRM muy por debajo; umbrales editables). Alarma con p < α (0,1 %): «Medición inflada» con confianza alta solo si la señal lo prueba (recuento «todas», más que clics o CRM); la alarma sin señal se titula «Conversiones muy por encima de lo normal: comprueba que no se cuentan de más», con confianza media y sin afirmar que Smart Bidding puja hacia conversiones falsas. Sospecha con p < 2 % y una segunda señal, con confianza media. El CRM se compara con la suma de todas las acciones principales sin llamada: si recibió al menos el 70 %, es una subida de verdad y no se avisa. Por acción principal (sin las de llamada) y, si ninguna avisa sola, la cuenta entera (ve la acción nueva que duplica). Sin base suficiente, «sin datos para afirmar» y el hallazgo vivo no se resuelve a ciegas.',
    tables: ['ads_daily_conversion', 'ads_conversion_actions', 'ads_settings']
  },
  {
    id: 'ads-smart-bidding-contexto',
    lane: 'Vigilar',
    name: 'Estado de Smart Bidding en los hallazgos (mejora G3)',
    description:
      'Con la puja de una campaña aprendiendo, limitada (pocos datos, poco inventario, gasto de baja prioridad) o mal configurada, la evidencia de los hallazgos estadísticos de esa campaña lo dice. Desde la tanda 3 solo «aprendiendo» de 21 días o menos baja la confianza a «media»: «limitada» puede ser crónica, «mal configurada» hace el aviso más grave y con más de 21 días aprendiendo eso ya es el problema (PUJ-01); se mencionan sin rebajar. Afecta a la desbocada del latido (4; la parada es un cero duro y no se rebaja) y, de la cuenta, a medición (12) y llamadas (7) si las campañas que aprenden llevan al menos la mitad de los clics de 7 días (si llevan menos, solo se menciona). El ritmo del mes (8), el día y el mes por encima del presupuesto y el presupuesto agotado comparan con el presupuesto y solo se mencionan. Las mismas reglas dan las observaciones PUJ-01 del diagnóstico.',
    status: 'built',
    file: 'lib/ads/bidding-status.ts',
    when: 'Después de cada regla, dentro de cada evaluación.',
    ai: 'Nada.',
    code: 'Estado del último día guardado (de los 3 últimos como mucho). No cambia título, gravedad ni canal. No se aplica al lanzamiento (una campaña nueva siempre aprende) ni a la caída de leads (el diagnóstico ya pesa Smart Bidding como causa). Una medición rota con la puja aprendiendo porque cambiaron las conversiones no baja: ese cambio la refuerza.',
    tables: ['ads_campaign_status_daily']
  },
  // --- Tanda 3: antes de encender cada aviso en una cuenta real (revisión experta de la tanda 2, D4, D3 y M7) ---
  {
    id: 'ads-festivos-guardas',
    lane: 'Vigilar',
    name: 'Festivos de España y guardas de la «parada» (tanda 3)',
    description:
      'Festivos nacionales y autonómicos de 2026 y 2027 precargados (BOE) que el calendario de la cuenta suma a lo apuntado a mano, que manda. La comunidad sale del local principal de la ficha del cliente (código postal, región o ciudad), de todos sus locales si coinciden o de la ubicación a la que apuntan las campañas; si no se sabe, solo los nacionales, y el título del festivo lo dice. Antes de llamar «parada» a un cero: ninguna semana de referencia a cero en ese tramo (si alguna lo estuvo, no se afirma ni se resuelve a ciegas), límite mensual del presupuesto no alcanzado (97 % de 30,4 × el diario) y, con un cambio propio de presupuesto, puja o estado en los 2 días anteriores, al parte con confianza media citando el cambio. La desbocada del mes cuenta la parte del mes en días de servicio según la programación (una campaña de lunes a viernes no da un falso aviso). En el lote de términos, la medición inflada apaga la estadística pero no el juez; la rama «cero» apaga los dos; el lote dice qué rama está abierta.',
    status: 'built',
    file: 'lib/ads/festivos-es.ts',
    when: 'Al construir la foto de cada evaluación y de cada diagnóstico (festivos) y dentro de las reglas 1 y 4; el lote de términos, al prepararlo.',
    ai: 'Nada (datos y cálculos).',
    code: 'Festivos: tabla del módulo con su fuente (resoluciones de la Dirección General de Trabajo), sin migración; las cuentas simuladas no los llevan (sus fechas se mueven con hoy). Sin las fiestas insulares de Canarias, la de Arán ni las locales. 2028 hay que añadirlo cuando salga su resolución (octubre de 2027): hasta entonces el registro avisa. Guardas en lib/ads/finding-rules.ts (stoppedWindow, monthLimitReached, recentOwnChange, serviceDaysOfMonth); umbral editable «parte del límite mensual» en Ajustes. Lote: measurementGateOf en lib/ads/terms.ts. Ningún umbral está calibrado: lo decide la repetición de 90 días.',
    tables: ['ads_diag_events', 'ads_audit_data', 'client_locations', 'ads_findings']
  },
  // --- Tanda 3 · lote 3C «Calibración y medición» (29 nov 2026): N1, N2, N3, N5, D9-2 y D9-3 ---
  {
    id: 'ads-calibracion',
    lane: 'Vigilar',
    name: 'Calibración: repetición de 90 días (mejora N1)',
    description:
      'La puerta de salida antes de encender los avisos con cuentas reales. Trabajo «ads.calibrar»: repite los últimos 90 días de cada cuenta seguida con las reglas de hoy, día a día («como si hoy fuera el día X»), sin crear hallazgos ni avisar y sin llamar a Google (no gasta cupo). Cuenta por regla y cuenta cuántas veces habría saltado (un hallazgo nuevo; los días siguientes del mismo no cuentan), por canal y por nivel, con los 3 últimos ejemplos, y lo enseña en Google Ads → Ajustes → «Calibración» con una recomendación por regla («lista para encender», «demasiado ruidosa», «sin datos» o «no se puede repetir») y la carga de cada cuenta (objetivo: menos de 1 interrupción al mes y menos de 4 avisos del parte a la semana). Cada ejemplo se marca «era real» o «falsa».',
    status: 'built',
    file: 'lib/ads/replay.ts',
    when: 'Los lunes desde las 05:00 de Madrid si la última tiene más de 6 días (planificador «ads calibracion», que lo mira una vez por hora), y con «Repetir 90 días» en Ajustes (admin). Un solo trabajo abierto a la vez.',
    ai: 'Nada (son cálculos).',
    code: 'Foto de cada día: solo los días anteriores (130 de base), el historial de cambios de los 32 días previos, el estado de cada campaña de entonces (lo contrario del primer cambio de estado posterior guardado) y, si un presupuesto cambió de importe después, ese día no se mira su gasto. Sin lo que es en vivo: dato horario, políticas, comprobaciones de la página (la etiqueta y el formulario, con lo último guardado). Se repiten la 4 (solo la parte diaria), 5, 6, 7, 8, 11, 12 y 14 con la misma precedencia que la evaluación real; no se pueden repetir la 1, 2, 3, 9, 10, 13 y 15 (y se dice por qué). Un hallazgo que pasa del parte a interrupción (sospecha → alarma) cuenta esa interrupción, sin episodio nuevo (lote 3.5, B1). Ruidosa: ≥ 0,34 interrupciones por regla, cuenta y mes (una por trimestre), ≥ 1 aviso del parte por cuenta y semana, o la mayoría de los ejemplos marcados como falsos (con al menos 2). Sin datos: menos de 60 días-cuenta comprobados. Con la cota al 95 % (Poisson) por encima de 0,34, «sin ruido, pero poca prueba» en vez de «lista» (con 2 cuentas y 90 días ninguna regla puede salir «lista»). El resultado va a ads_calibration_runs (una fila por agencia) y las marcas a ads_calibration_marks, una fila por ejemplo (lote 5B, migración 0096: antes en ads_settings.state, que se leía cada 30 s; repetir no borra las marcas y marcar es una sola sentencia). La repetición cede el bucle de eventos cada 7 días repetidos (replayAccountYielding).',
    tables: ['ads_calibration_runs', 'ads_calibration_marks', 'ads_settings', 'ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_change_events', 'ads_campaigns', 'ads_budgets', 'ads_landing_urls']
  },
  {
    id: 'ads-calibracion-pantalla',
    lane: 'Vigilar',
    name: 'Ajustes → Calibración (pantalla)',
    description:
      'Tabla por aviso con su recomendación, las veces, las interrupciones por cuenta y mes y los avisos del parte por cuenta y semana; al abrir una fila, cada cuenta con sus niveles y ejemplos y los botones «Era real» / «Falsa». Debajo, la carga de cada cuenta y lo que no se puede repetir con su motivo. Con datos simulados lo avisa (no sirve para decidir con cuentas reales).',
    status: 'built',
    file: 'app/(dashboard)/dashboard/ads/ajustes/calibracion-view.tsx',
    when: 'Al abrir Google Ads → Ajustes (solo admin).',
    ai: 'Nada.',
    code: 'Acciones de administración con guard en el servidor (lib/ads/calibration-actions.ts): encolar la repetición y guardar la marca de un ejemplo. Lote 5B: bajo la recomendación de cada aviso, «En la vida real: N de M avisos útiles» con enlace a Aprendizaje.',
    tables: ['ads_calibration_runs', 'ads_calibration_marks', 'ads_settings']
  },
  // --- Tanda 5 · lote 5B «Avisos útiles y reglas pendientes» (29 nov 2026): G7, D11 y D13 ---
  {
    id: 'ads-avisos-utiles',
    lane: 'Aprender',
    name: 'Avisos útiles que recalibran con una persona (G7, APR-07)',
    description:
      'Con lo que la gente responde a cada hallazgo y las marcas «era real» / «falsa» de la calibración, qué parte de cada aviso sirvió, por regla y por cuenta, en los últimos 90 días (o desde la última decisión sobre su umbral). Útil: «Ya está arreglado», «Lo arreglo yo», «Crear tarea», «Esperando al cliente» y «Era real»; ruido: «Falsa alarma» y «Falsa»; no cuentan «El cliente lo quiere así», «Ya lo sabía» (un acuse; tanda 6), «Posponer» ni los avisos sin respuesta. Objetivo: 60 % útiles, 40 % en los cinco críticos (medición, lead que no llega, llamadas, parada o desbocada y rechazo con gasto). Si un aviso es ruidoso, propone un paso del umbral de la REGLA de la que viene el ruido (tanda 6: un tipo agrupa varias reglas; solo si el 80 % del ruido es de una, sale de al menos 2 cuentas y no se concentra en una); lo aprueba o lo descarta una persona de administración en Google Ads → Aprendizaje, nunca cambia solo. Dice de qué regla y de qué cuenta viene el ruido, si «Ya lo sabía» pasa de la mitad («llega cuando ya se sabe»), si más de la mitad se quedan sin respuesta y la mediana de horas hasta la primera respuesta.',
    status: 'built',
    file: 'lib/ads/usefulness.ts',
    when: 'Al abrir Aprendizaje o Ajustes → Calibración (se calcula al vuelo, sin tarea del planificador).',
    ai: 'Nada (son cuentas).',
    code: 'Cuenta la última respuesta que no sea «Posponer» después de la última reapertura. Sin datos por debajo de 5 respuestas útiles o de ruido; útil desde el objetivo de su tipo (usefulTarget: 60 %, 40 % en los críticos); ruidosa si ni el techo del intervalo de Wilson al 95 % llega al objetivo; dudosa entre medias (puede ser azar). La regla de cada hallazgo sale de su clave de causa (ruleOf; la parada por horas o por día, por la rama de la evidencia); las marcas de la calibración no dicen la regla y cuentan en contra. Un umbral por regla (KNOBS): parada por horas ×1,5 impresiones esperadas, caída del día +0,10, desbocada +0,5 veces lo típico, gasto del día +0,3, del mes +0,05, ritmo ×1,5, agotado +1 día, inflada +0,5, α de racha, latido, conciliación y llamadas a cero ÷3 (la propuesta lo dice en días de silencio; el valor, en «Detalles técnicos»), llamadas perdidas +0,10, lanzamiento +1 CPL, pausado ×2, rechazo ×2, término nuevo ×1,5 y diagnóstico +0,10, siempre dentro de sus límites. Etiqueta, arranque, cierre y reactivar se cambian a mano; los hechos (1, 3, 15), el cambio ajeno y el lote no tienen umbral, y se dice. El rastro guarda la clave del umbral, que identifica la regla (sin migración). Aprobar recalcula en el servidor y exige la misma cifra que vio la persona; aplica el umbral con el guardado normal de Ajustes y deja rastro en ads_threshold_decisions; aprobar o descartar reinicia la cuenta de ese aviso. Solo cuentan las cuentas del modo actual (simulado o real). Lo que no mide: lo que no se avisó y luego fue un problema (calibración y casos de oro).',
    tables: ['ads_findings', 'ads_finding_responses', 'ads_calibration_marks', 'ads_threshold_decisions', 'ads_settings', 'ads_accounts']
  },
  {
    id: 'ads-autor-desconocido-socios',
    lane: 'Vigilar',
    name: 'Autor desconocido y socios insignificantes (D11 y D13)',
    description:
      'D11: un cambio del historial sin correo y sin un tipo de cliente de Google ya no se clasifica como «Google»: es «desconocido», y el hallazgo 11 lo titula «Cambio de autor desconocido», sin atribuírselo a nadie. D13: en la auditoría, unos euros de socios de búsqueda en 30 días (menos de medio CPL máximo, o de 3 veces el suelo sin objetivo) son «bien» con «gasto insignificante: nada que decidir»; las redes de PMax que el control no conoce se enseñan aparte con su gasto, para añadirlas cuando la primera respuesta real diga cuáles son.',
    status: 'built',
    file: 'lib/ads/rules.ts',
    when: 'Al descargar el historial de cambios (clasificación), en la regla 11 y en la auditoría diaria.',
    ai: 'Nada.',
    code: 'classifyActor en lib/ads/rules.ts; ruleForeignChange en lib/ads/finding-rules.ts; regressionCause, partnersNegligible y otherNetworks en lib/ads/audit-rules.ts; el CPL máximo del objetivo entra en la foto de la auditoría (lib/ads/audit.ts). Los cambios ya guardados como «google» no se reclasifican (hoy solo hay cuentas simuladas).',
    tables: ['ads_change_events', 'ads_audit_items', 'ads_goals']
  },
  {
    id: 'ads-medicion-retraso-etiqueta',
    lane: 'Vigilar',
    name: 'Medición rota: retraso, etiqueta desaparecida y clics fuera de banda (mejoras N2, N3, N5, D9-2 y D9-3)',
    description:
      'Dentro del hallazgo 12. N2: las acciones importadas de Analytics no cuentan sus 2 últimos días (llegan tarde) y la evidencia lo dice; las subidas (UPLOAD, Salesforce, ventas en tienda; lote 3.5, E6) no cuentan tantos días como el mayor hueco entre días con conversiones de su base (entre 2 y 10) y, mientras no se mida su retraso real, no pasan de sospecha (necesitan una segunda señal). N3: la comprobación diaria del formulario guarda la huella de etiquetas de la página (contenedor GTM-, Google Ads AW-, Analytics G-) y desde cuándo; si una que llevaba 7 días desaparece de una página con gasto (dos comprobaciones sin verla y sin otra del mismo tipo), es segunda señal de la medición rota (con 2 días a cero, confianza alta) o, sola, un aviso del parte «la página X ya no carga el contenedor Y desde el día D» (rama «etiqueta»). N5: con más del doble de clics y cero conversiones sí se prueba (tráfico raro o medición rota); con los clics hundidos, la regla dice «sin comprobar»; el borrador al cliente de una sospecha lo dice como posibilidad. D9-2: «más conversiones que clics» solo con 10 clics ese día. D9-3: con una acción principal nueva, el título dice «las conversiones se han duplicado desde que cuenta X».',
    status: 'built',
    file: 'lib/ads/tag-check.ts',
    when: 'La huella, con la prueba diaria del formulario (ads.landing); lo demás, con la regla 12.',
    ai: 'Nada.',
    code: 'Sin petición nueva: usa el mismo HTML que ya descarga la prueba del formulario. Límite: solo ve lo que está en el HTML servido; una etiqueta rota dentro del gestor de etiquetas no se ve. El retraso no usa ads_conversion_lag: mide el tiempo entre el clic y la conversión, no lo que tarda en aparecer, y la regla cuenta por fecha de conversión.',
    tables: ['ads_landing_urls', 'ads_daily_conversion', 'ads_conversion_actions']
  },
  // --- Tanda 5 · lote 5A «Cuota y profesor de subasta» (29 nov 2026): D5, G1, D12 y F3 ---
  {
    id: 'ads-cuota-foto',
    lane: 'Descargar',
    name: 'Cuota de impresiones de 7 y 30 días, tal y como la da Google (mejora D5)',
    description:
      'Una foto al día de la cuota de impresiones de Búsqueda de cada campaña para los últimos 7 y 30 días maduros (hasta hoy menos tres días), pedida sin segmentar por día: es la misma cifra que enseña Google Ads (sumar días nunca la reproduce). Siete cuotas: la que sale, la perdida por presupuesto y por ranking, parte superior, arriba del todo, concordancia exacta y cuota de clics.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Dentro de la pasada de métricas, una vez al día: en la de las 13:00 (con el día de ayer ya asentado) o en la primera que llegue si la cuenta aún no tiene ninguna foto.',
    ai: 'Nada.',
    code: 'Consultas aisladas «campaign_share_window» y, aparte, «campaign_share_extra» con las tres cuotas menos probadas (4 operaciones al día por cuenta, una vez al día aunque no deje filas o falle, clase de cupo «diaria», tipo «cuota»; en la sonda de compatibilidad). Si Google la rechaza, se queda sin cupo o falla la red, se anota en el cursor de «métricas» y la cuota se calcula de los días; nunca tumba las métricas. «Menos del 10 %» (0,0999) y «más del 90 %» (0,9001) se guardan tal cual y se traducen al enseñarlos. Se guardan 400 días de fotos.',
    tables: ['ads_campaign_share', 'ads_sync_state', 'ads_api_usage']
  },
  // --- Rediseño E6 (2 dic 2026, migración 0099): docs/ads/REDISENO-ADS.md §9 «Datos nuevos» ---
  {
    id: 'ads-detalle-diario',
    lane: 'Descargar',
    name: 'Rendimiento por grupo, palabra clave y anuncio (rediseño E6)',
    description:
      'Los datos de la mesa de trabajo de Eury: impresiones, clics, coste, conversiones y valor de cada grupo de anuncios, palabra clave y anuncio, día a día; el nombre, el texto, la concordancia, el estado, la eficacia y la URL de cada pieza; y una foto diaria de 30 días de lo que no se puede sumar (cuota, parte superior, primera posición y perdida por ranking) por grupo y por palabra. La perdida por presupuesto solo existe por campaña.\n\nLectura: Rendimiento usa maturePeriod para sumar solo hasta hoy menos tres días; el selector y los enlaces conservan el periodo pedido; sin días maduros no consulta estadísticas. Las cuotas de campañas usan fotografía del mismo intervalo exacto o agregación diaria ponderada; grupos y palabras requieren fotografía exacta, sin inventar un respaldo diario. Las fotos de detalle abarcan 30 días maduros. D2 en otras vistas sigue pendiente.',
    status: 'built',
    file: 'lib/ads/sync.ts',
    when: 'Dentro de la pasada de métricas, una vez al día (en la de las 13:00): primera carga y transición de cuentas antiguas, 32 días cerrados para cubrir 30 maduros. La marca de cobertura solo avanza si grupo, palabra y anuncio se descargan bien; un fallo parcial conserva el reintento. Después se refrescan los últimos 4 días o desde 3 antes del último dato bueno, lo que empiece antes, con límite de 32.',
    ai: 'Nada.',
    code: 'Seis consultas aisladas «detail_*» (la sexta, campaña × dispositivo × red por día, desde el 3 dic, 92 días la primera vez, para el «¿por qué?» por dispositivo y red) (lib/ads/detail-queries.ts; una por nivel y día, solo filas con impresiones, y dos de ventana sin segmentar por día), clase de cupo «diaria», tipo «detalle», en la sonda de compatibilidad (familia RQ). Al volver a pedir un tramo se sustituye entero (borrar e insertar en una transacción), para que una pieza que dejó de tener impresiones no se quede con la cifra vieja. Cada nivel va aislado: si Google rechaza su consulta, se queda sin cupo o falla la red, se anota en el cursor de «métricas» y los demás siguen; nunca tumba las métricas. El id de criterio solo es único dentro de su grupo. Se guardan 400 días. Bajo petición (botón «Descargar los 90 días» de Rendimiento, permiso de edición), un trabajo de fondo «ads.detalle_90» rellena hacia atrás hasta 92 días con la clase de cupo «fondo»; las piezas viejas no pisan el nombre ni el estado de hoy.',
    tables: ['ads_daily_ad_group', 'ads_daily_keyword', 'ads_daily_ad', 'ads_daily_segment', 'ads_detail_entity', 'ads_detail_window', 'ads_sync_state', 'ads_api_usage']
  },
  {
    id: 'ads-cuota-agregacion',
    lane: 'Decidir',
    name: 'Cuota bien agregada: por impresiones elegibles (mejora D5)',
    description:
      'Antes la cuota perdida se agregaba de dos maneras y las dos la infravaloraban (ponderada por las impresiones conseguidas en planificación, media simple de los días en el guion de revisión). Ahora un único ayudante: la cifra de Google si ambos extremos de la foto coinciden exactamente con el periodo solicitado; si no, la de los días ponderada por las impresiones elegibles (impresiones ÷ cuota), sin los días «menos del 10 %» y solo si lo que entra cubre el 80 % de las búsquedas ELEGIBLES (tanda 6, R5: un día «menos del 10 %» pesa sus elegibles mínimas, impresiones ÷ 0,0999; antes se medía en impresiones y la cifra salía inflada; si no llega, «sin cifra», nunca cero). Lo usan la planificación (presupuesto, topes de CPC, Microsoft Ads, descomposición del KPI), el guion de revisión y el aviso de presupuesto agotado.',
    status: 'built',
    file: 'lib/ads/share.ts',
    when: 'Al hacer la revisión de planificación, al abrir la ficha de la cuenta y en cada evaluación de las reglas.',
    ai: 'Nada (son cálculos).',
    code: 'windowShare, bestShare, combineShares y usableShare (puras, con pruebas a mano). latestShareSnapshots filtra el rango antes de escoger la última foto; Rendimiento, Visibilidad y su cuota de cartera usan fechas maduras por zona de cuenta. Planificación, sus productores auxiliares y el guion usan ventanas maduras; la comparación sectorial conserva el intervalo de la referencia publicada. detectPerf exige cuota del intervalo exacto o respaldo diario ponderado, manteniendo su margen de atribución de siete días. La regla de presupuesto agotado (budgetLostShare7) recibe la cuota cruda y pesa los días «menos del 10 %» con sus elegibles mínimas: la pérdida es un suelo (tanda 6, R5). «¿Tiene objetivo de CPA?» queda «no se sabe» si su consulta aislada falló sin valor anterior: el «por diseño» de la regla y de la planificación no se afirma.',
    tables: ['ads_campaign_share', 'ads_daily_campaign', 'ads_campaigns']
  },
  {
    id: 'ads-profesor-subasta',
    lane: 'Ver',
    name: 'Visibilidad: el profesor de subasta y la tabla de campañas (mejoras G1 y F3)',
    description:
      'En la ficha de la cuenta, «Campañas» (estado, presupuesto del día, gasto, leads y CPL de 7 y 30 días y en cuántas búsquedas sale) y «Visibilidad»: por campaña de Búsqueda, una frase («De cada 100 búsquedas en las que podías salir, saliste en 62. Perdiste 25 porque se acabó el presupuesto y 13 porque al anuncio le faltó fuerza (puja o calidad)»), una barra de tres tramos, la tendencia de 8 semanas frente a su propia media y la lectura del árbol: marca (tanda 6.2: perder por presupuesto desde el 5 % es urgente y perder por ranking desde el 10 % no es normal), presupuesto (con CPL dentro del máximo: argumento; sin máximo: fijarlo antes; por encima: no subir; sin objetivo: por diseño; «menos del 10 %»: reducir lo que cubre, con acción y no la última), cambio propio de puja u objetivo (tanda 6.2: antes de culpar a la competencia, del historial de cambios), anuncio o página (ranking que sube y nivel de calidad que baja: va antes que competencia, R4), competencia (ranking y CPC que suben y parte superior que baja, con la calidad estable), mercado (menos impresiones con la cuota estable, salvo palabras o negativas tocadas) u objetivo demasiado exigente (más de 7 de cada 10 por ranking). Cada recomendación dice qué hacer, cuánto costaría (lo esperable, X ÷ (1 − X); el techo X ÷ S en «Todas las cifras») y con qué confianza. «¿Qué significa cada cifra?» desplegable con el glosario común. En Cartera, columna «Sale en» por cuenta (30 días de Búsqueda, ponderada por elegibles).',
    status: 'built',
    file: 'lib/ads/share-views.ts',
    when: 'Al abrir la ficha de la cuenta.',
    ai: 'Nada: reglas fijas y aritmética.',
    code: 'shareReading y ownChangesOf en lib/ads/share.ts; portfolioShares (Cartera, tres consultas para todas las cuentas) en lib/ads/share-views.ts. Umbrales del árbol (10 % por presupuesto, 5 % en marca, +8 puntos de ranking con al menos 300 impresiones en 2 semanas, +10 % de CPC, −5 puntos de parte superior, −20 % de impresiones, 70 % de ranking con objetivo, 10 % de ranking en marca) como criterio propuesto, sin calibrar. La confianza baja con la cifra calculada de los días, con menos de 300 impresiones, con menos de 10 leads o sin CPL máximo. Marca por el nombre o la marca de la ficha. Sin historial de cambios, «no se sabe» (nunca «no hubo»). Solo lectura: nada cambia en Google Ads.',
    tables: ['ads_campaign_share', 'ads_daily_campaign', 'ads_campaigns', 'ads_budgets', 'ads_quality_daily', 'ads_plan_reviews', 'ads_change_events']
  },
  {
    id: 'ads-escenarios-cota',
    lane: 'Decidir',
    name: 'Escenarios de presupuesto honestos (mejora D12)',
    description:
      'Con solo el histórico semanal ya no se enseñan escenarios con cifra de leads (la pendiente mide la temporada, no el presupuesto). En su lugar, lo esperable: «la búsqueda sin marca deja de salir en 1 de cada 3 búsquedas porque se le acaba el presupuesto; con más presupuesto, lo esperable es +X % de impresiones (como mucho +Y % si además mejorara el ranking); entre 0 y N leads más, normalmente más caros», y los cambios reales de presupuesto de ±20 % con sus 14 días antes y después. Los escenarios con cifra quedan para cuando hay simuladores de Google.',
    status: 'built',
    file: 'lib/ads/plan-rules.ts',
    when: 'En cada revisión de planificación.',
    ai: 'Nada.',
    code: 'budgetBound y budgetChangeEvidence. Tanda 6 (Fable R1): lo esperable es X ÷ (1 − X) (las búsquedas recuperadas se ganan como las de ahora); X ÷ S (pérdida ÷ cuota) es el techo teórico, solo con mejor ranking. El coste del lead de más solo se estima con los simuladores.',
    tables: ['ads_campaign_share', 'ads_daily_campaign', 'ads_change_events', 'ads_plan_reviews']
  },
  // --- Tanda 6 (29 nov 2026): 6.1 vista previa, 6.3 día de la cuenta real y 6B Ajustes, acuerdo y mes ---
  {
    id: 'ads-vista-previa',
    lane: 'Avisar',
    name: 'Vista previa de los avisos: qué te habría llegado y qué habrías perdido (6.1)',
    description:
      'La puerta para encender avisos (Ajustes → «Vista previa de los avisos»). «Qué te habría llegado»: la última repetición de 90 días repartida con el reparto guardado de «Avisos y tareas»: por persona, interrupciones por Telegram, correos y avisos del parte al mes y por regla, quién recibe cada regla y en qué cuentas cae al dueño por no tener gestor. «Qué habrías perdido»: para cada regla repetible con umbral (la propuesta de Aprendizaje si la hay, si no un paso hacia «más callado», o el valor que se escriba), repite esa regla 90 días con el umbral de hoy y con el nuevo y compara aviso a aviso: perdidos (con cuántos estaban marcados «era real»), los que llegarían más tarde, los que pasarían de interrumpir al parte, y qué casos de oro de esa regla dejaría de ver o callaría. No cambia ningún umbral ni envía nada. También cuenta las propuestas de tarea con más de 24 h sin decidir (A10).',
    status: 'built',
    file: 'lib/ads/previa.ts',
    when: 'Al abrir la pantalla (lo que habría llegado, con la repetición guardada) y al pulsar «Ver qué habrías perdido» en una regla (la repetición de esa regla, bajo demanda; uno a la vez por agencia, como mucho 40 cuentas).',
    ai: 'Nada.',
    code: 'Reglas puras en lib/ads/previa-rules.ts (previewDeliveries con resolveRecipients de Avisos y tareas; compareEpisodes casa cada aviso con el de la misma cuenta y causa hasta 14 días después; goldenRows: un caso de oro «lo ve» si su regla salta en su cuenta entre 3 días antes y 7 después). La lista entera de episodios sale de replayEpisodes (lib/ads/replay.ts, el mismo recorrido que la repetición semanal). Solo se repite la regla del cambio: la precedencia con las demás no se aplica y se dice (las cifras son un techo). Acción de administración con guard: computeAdsWhatIfAction (lib/ads/previa-actions.ts). Sin red ni cupo.',
    tables: ['ads_calibration_runs', 'ads_calibration_marks', 'ads_golden_cases', 'ads_alert_routes', 'ads_task_proposals', 'ads_daily_campaign', 'ads_daily_conversion', 'ads_change_events']
  },
  // --- feature/ads-final-avisos2: encender los avisos ------------------------------------------------------------------------
  {
    id: 'ads-encender',
    lane: 'Avisar',
    name: 'Encender los avisos: solo sale lo nuevo (E3)',
    description:
      'Ajustes → Avisos: el interruptor pasa por un resumen que hay que confirmar (lo acumulado en sombra que no saldrá, los urgentes de las últimas 24 h que sí, qué tipos avisan y a quién, los que están en «Nada», interrupciones al mes por persona de la repetición de 90 días y qué tipos salen «no listos» por las respuestas de Hoy). Al confirmar, lo acumulado en modo sombra pasa a «sombra» (sigue en Hoy y nunca se envía, tampoco al vencer un silencio ni como propuesta de tarea por Telegram) y el dueño recibe un único mensaje con la cifra y los urgentes de más de 24 h uno a uno.',
    status: 'built',
    file: 'lib/ads/encender.ts',
    when: 'Al pulsar el interruptor (resumen) y al confirmar (encendido).',
    ai: 'Nada.',
    code: 'switchAlertsOn: una transacción que pasa alerts_enabled de falso a verdadero (UPDATE … WHERE alerts_enabled = false RETURNING: solo marca quien de verdad lo cambia; dos clics no pierden hallazgos nuevos) y marca notify_state «sombra» con switchOnBacklog (lib/ads/avisos-rules.ts). Mensaje al dueño por la cola del núcleo con clave por la hora del cambio. Resumen: switchOnPreview, acción de administración previewAdsAlertsSwitchOnAction (lib/ads/actions.ts). Lo de «sombra» no crea tareas automáticas ni avisa de propuestas (lib/ads/avisos-tasks.ts). E9: cada latido guarda en el cursor de «latido» la última hora con impresiones (lib/ads/hourly-lag.ts) y Ajustes enseña el retraso medido frente al margen de 2 h. E8: una operación de vigilancia aplazada hoy es «crítico» en Salud.',
    tables: ['ads_settings', 'ads_findings', 'ads_alert_routes', 'ads_task_proposals', 'ads_sync_state', 'ads_api_usage']
  },
  {
    id: 'ads-dia-cero',
    lane: 'Conectar',
    name: 'Día de la cuenta real: la lista de comprobación con su estado (6.3)',
    description:
      'Ajustes → «Día de la cuenta real»: la lista del plan (antes, día 0, días 1 a 3 y, desde el lote final, días 3 a 7, las dos semanas en sombra y «cuándo se enciende cada cosa») convertida en pasos con su estado (comprobado, pendiente, revisar, hecho a mano o simulado), su criterio de «aceptable» (criterio del plan, sin medir) y lo que ve la herramienta: la credencial, la prueba de conexión, las cuentas descubiertas, la sonda (críticas, aisladas, sin filas, variante de fechas; si falla una crítica, se para ahí), la primera pasada, el cupo de hoy y de ayer por cuenta (con la proyección a 25), el histórico pendiente, la cobertura de 14 días, la calibración, los interruptores, las fichas (cliente, gestor, CPL, código postal) y BASE_URL. Arriba, el resumen, lo que bloquea y lo que es solo de Enric (acceso Basic, credenciales, BASE_URL, códigos postales, ficha de Eury, copia, auditoría). En modo simulado se ensaya entero y las marcas se guardan aparte. Lote final (veredicto de Fable): los dos pasos del cupo cuentan solo el régimen (sin histórico ni sonda, que se dice aparte); el paso 1 dice qué comprobar tanto si el nivel de acceso es del proyecto de Google Cloud como del token; la prueba de conexión guarda con qué credencial se hizo y no vale la del simulado; pasos nuevos: festivos, hora de conexión, purgas (apagadas: pendiente del OK de Enric, con su interruptor), enlace a Google Ads, ampliar a 5 y a 25 con la proyección al 70 % del cupo, carga, auditoría a mano, marcas de Hoy en sombra, términos, coste de IA, aviso de prueba a Eury y una fila por cada «cuándo se enciende» (hechos al dueño con cero falsos, parte a Eury con el 60 % útiles y ningún tipo por debajo del 40 %, tareas con aprobación con reparto y gestor; las demás, a mano y en «Revisar» si se encienden sin marcar la condición).',
    status: 'built',
    file: 'lib/ads/dia-cero.ts',
    when: 'Al abrir la pantalla (se calcula al vuelo, sin red). Las marcas, al pulsar «Marcar hecho».',
    ai: 'Nada.',
    code: 'Reglas puras en lib/ads/dia-cero-rules.ts (dayZeroSteps, dayZeroSummary). Las marcas de los pasos que solo puede comprobar una persona van a ads_settings.state.diaCero (diaCeroSim en simulado) con una sola sentencia jsonb_set, sin migración; los pasos automáticos no se marcan. Acción de administración con guard: markAdsDayZeroStepAction. Lote final: setAdsPurgeEnabledAction (purgas) y las respuestas de Hoy por tipo (usefulnessView de lib/ads/usefulness.ts) para la sombra y el encendido.',
    tables: ['ads_settings', 'ads_accounts', 'ads_sync_state', 'ads_api_usage', 'ads_daily_coverage', 'ads_calibration_runs', 'ads_goals', 'ads_write_settings']
  },
  {
    id: 'ads-ajustes-acuerdo-mes',
    lane: 'Ver',
    name: 'Ajustes, acuerdo y mes sin atascos (6B: U20, U21, U24, U29, U30, U31, A8 y A10)',
    description:
      'U29: los umbrales de Ajustes agrupados por regla y plegables, con los cambiados frente a los de partida y los sin guardar marcados, aviso al salir y un índice de la página. U20: el acuerdo separa «Guardar borrador» (en este navegador, sin versión) de «Pactar y activar (versión nueva)», marca en rojo lo que falta y no avisa al salir si no se puede guardar. U21: el informe y el cierre del mes avisan al salir con cambios, y el cierre dice que no se puede reabrir. U24: los cierres del cliente y lo pedido al cliente se editan (y un cierre ya empezado se puede apuntar). U30: la clave de escritura solo se vacía si se guardó. U31: el sector del benchmark se elige de una lista («Otro» se guarda sin tildes, como la ficha). A8: «Reparto recomendado» en Avisos y tareas (no guarda hasta pulsar «Guardar»). A10: la pantalla dice que «Encargar» también cierra la propuesta y que no caduca.',
    status: 'built',
    file: 'app/(dashboard)/dashboard/ads/ajustes/alertas-view.tsx',
    when: 'En Ajustes, Avisos y tareas, el acuerdo, el mes, la ficha de la cuenta y su planificación.',
    ai: 'Nada.',
    code: 'lib/ads/threshold-families.ts, lib/ads/sector-options.ts, acuerdo/agreement-check.ts (puros). Acciones de edición con guard: updateAdsClosureAction (lib/ads/actions.ts, updateClosure en lib/ads/signals.ts: el id del cierre no cambia) y updateAdsPendingAction (lib/ads/revision-actions.ts, editPending en lib/ads/revision.ts).',
    tables: ['ads_closures', 'ads_client_pendings', 'ads_goals', 'ads_plan_accounts', 'ads_settings']
  },
  // --- Lote 6C (29 nov 2026): carga con 25 cuentas y purga de lo que crecía sin fin (R10, R11) ---
  {
    id: 'ads-carga-retencion',
    lane: 'Vigilar',
    name: 'Carga con 25 cuentas y purga de políticas y entregas (R10, R11; purga apagada: pendiente del OK de Enric)',
    description:
      'Prueba de carga (tests/ads-carga.test.ts) con el modo de carga del simulador (20 cuentas de relleno sin escenario más las 5 de siempre, 13 meses de histórico): mide la descarga completa, la evaluación de toda la agencia (cada cuenta muy por debajo de los 180 s de su trabajo y la agencia por debajo de 5 minutos), Hoy, Cartera y la ficha (menos de 800 ms cada una) y lo que hace el bucle de avisos cada 30 s. Purga semanal en la limpieza del núcleo: políticas por grupo y día a 180 días y entregas de avisos a 400 (nunca una «pendiente»). Lote final: la purga está APAGADA (pendiente del OK de Enric: borra filas). La limpieza semanal la salta mientras ads_settings.state.purgeEnabled no sea true; la enciende un admin en Ajustes → Día de la cuenta real (paso 9, con confirmación).',
    status: 'built',
    file: 'lib/ads/register.ts',
    when: 'La prueba, antes de cada despliegue con la batería; la purga, en la limpieza semanal del núcleo (registerRetention).',
    ai: 'Nada.',
    code: 'simSetLoadAccounts (apagado por defecto; solo lo enciende la prueba en su proceso). purgePolicyDays (lib/ads/store.ts) y purgeDeliveries (lib/ads/avisos-store.ts) con ventanas propias, no las del panel, detrás de adsPurgeOn (lib/ads/dia-cero.ts; apagada por defecto). Interruptor: setAdsPurgeEnabledAction (lib/ads/previa-actions.ts, solo admin).',
    tables: ['ads_ad_group_policy_daily', 'ads_alert_deliveries']
  },
  // --- Pestaña «Datos» de una cuenta (29 nov 2026, petición de Enric para Eury) ---
  {
    id: 'ads-vista-datos',
    lane: 'Ver',
    name: 'Pestaña «Datos»: por días, por campaña, por acción de conversión y por horas',
    description:
      'Sub-pestaña de cada cuenta (Resumen · Datos · Términos…) para comprobar lo que dicen los hallazgos y diagnosticar sin abrir Google Ads. No replica Google Ads: vista acotada y de solo lectura sobre lo ya descargado. Periodo en la URL (últimos 7, 14, 30 o 90 días, que acaban ayer, o desde/hasta, con tope de 400 días) y comparación con el periodo anterior de la misma duración, que se puede quitar; filtro por campaña. Por días: gasto, impresiones, clics, CTR, CPC, conversiones (por día del clic y por día de la conversión), tasa de conversión, CPL, cuota y lo perdido por presupuesto y por ranking (ponderados por elegibles, lib/ads/share.ts), con la fila marcada si es festivo, si el día está incompleto, sin confirmar o sin datos («sin datos» nunca es 0; un día confirmado sin filas sí lo es), si es hoy y si hubo cambios (de la agencia, del cliente, de Google, de una herramienta o de autor desconocido); totales y diferencia con el anterior (con días sin datos o en curso en un lado, las sumas no se restan; los cocientes sí), y gráfico propio (SVG, sin librería). Por campaña: tabla ordenable. Por acción: principal o secundaria y aviso de las importadas y subidas que llegan con retraso (N2/E6). Por horas: un día de los últimos 60, con el porqué si no hay (solo existen desde que se sigue la cuenta; el latido solo descarga el día en curso). Descargar CSV de la tabla visible (en el navegador). Desde cada hallazgo y desde la pantalla Hallazgo, «Ver estos datos» abre la pestaña con las fechas y la campaña de la evidencia (sin fechas, los 14 días que acaban el día en que se vio el hallazgo; las reglas por horas abren «Por horas» en ese día y la de conversiones a cero, «Por acción»).',
    status: 'built',
    file: 'lib/ads/datos-views.ts',
    when: 'Al abrir la pestaña o cambiar el periodo, la campaña o la vista.',
    ai: 'Nada.',
    code: 'Puro en lib/ads/datos.ts (periodo, agregación, comparación, marcas, enlace desde el hallazgo) y lib/ads/datos-csv.ts (CSV y orden, también en el navegador). Lecturas agregadas en SQL por tenant y cuenta (por día, por campaña, por día y acción, por hora); la cuota se lee por campaña y día solo de Búsqueda. Ver con «view»; sin acciones de servidor ni llamadas a Google.',
    tables: ['ads_daily_campaign', 'ads_daily_conversion', 'ads_daily_coverage', 'ads_hourly_campaign', 'ads_campaign_status_daily', 'ads_change_events', 'ads_conversion_actions', 'ads_campaigns']
  },
  // --- ADS-17 (17 dic 2026, rama codex/ads-departamento-17): cambios locales sin revisión de Codex ni publicación. ------
  // Por eso van «in_progress». Ninguno escribe en Google Ads ni amplía permisos; método en docs/ads/OPTIMIZACION-PPC.md.
  {
    id: 'ads-datos-matriz-horas',
    lane: 'Ver',
    name: 'Datos → Por horas: matriz día de la semana × hora del periodo (ADS-17-DATOS)',
    description:
      'En la vista «Por horas» de Datos, además del día suelto, una matriz lunes-domingo × 0-23 h del periodo elegido con coste, clics, conversiones o CPL, en total o en media por día visto, y su CSV. Describe; no recomienda excluir horas ni días. Una celda sin ningún día visto es «sin datos» (nunca 0), la vista en parte es «parcial» y el CPL sin conversiones es «sin conversiones». Mezcla todas las acciones de conversión y no separa dispositivo (OPTIMIZACION-PPC.md, T12 y §4).',
    status: 'in_progress',
    file: 'lib/ads/hour-matrix.ts',
    when: 'Al abrir Datos en la vista «Por horas»; solo entonces se lee la matriz.',
    ai: 'Nada.',
    code: 'Puro en lib/ads/hour-matrix.ts (sin importaciones: también lo usa el componente de cliente). Lectura en datos/hour-matrix-data.ts de ads_hourly_campaign, que ya guarda el latido: sin llamadas nuevas a Google. Solo existen los 60 días que guarda el latido. Si la lectura falla, la vista lo dice y el resto de Datos sigue. Ver con «view»; sin acciones de servidor.',
    tables: ['ads_hourly_campaign']
  },
  {
    id: 'ads-franjas-horarias',
    lane: 'Vigilar',
    name: 'Franjas horarias a revisar por campaña (ADS-17-HORAS, amplía PUJ-07; diagnóstico exploratorio)',
    description:
      'Dentro de la revisión de planificación, PUJ-07 busca además franjas de 2 a 6 horas seguidas fuera de la madrugada que convierten la mitad o menos de lo esperado con la tasa del resto del día. Sale un «Revisar» R0 por franja (como mucho 2 por campaña), de tipo evidencia y sin predicción: nunca propone porcentaje de puja, exclusión, ahorro ni probabilidad de azar (se prueban 120 franjas). Los pasos son validar en otro periodo, comprobar retardo, calidad y seguimiento; nada se aplica desde aquí. Con Smart Bidding también se señala, solo para investigar. La madrugada de PUJ-07 con datos insuficientes pasa también a «Revisar». Si los datos no bastan, «Franjas horarias: sin comprobar» con el motivo, y una nota con las campañas de búsqueda que no se pudieron evaluar. Umbrales provisionales, sin validar con una cuenta real.',
    status: 'in_progress',
    file: 'lib/ads/hour-opportunities.ts',
    when: 'En cada revisión de planificación, bajo el mismo apagado por volumen de PUJ-07.',
    ai: 'Nada (cribado de Poisson y cuentas).',
    code: 'Puro: lee el desglose de segmentos ya descargado (90 días, campaña × dispositivo × día × hora en la hora de la cuenta). Solo señala con medición sana, datos horarios de ≤ 14 días que cuadran con el diario (tolerancia de HOUR_RULES), campaña de Búsqueda, sin cambio de estrategia ni pérdida por presupuesto por encima del tope, y los mínimos de días, clics y conversiones de HOUR_RULES. La franja pasa un cribado interno de Poisson corregido por las franjas probadas (Bonferroni), gasto ≥ 2 CPA del resto y, con desglose por día, repetirse en ≥ 3 días; el cribado nunca se enseña como probabilidad. La madrugada de PUJ-07 no se repite (una sola definición: nightTotals, nightFlagged; nightGaps decide si es propuesta o «Revisar»). Umbrales fijos (HOUR_RULES), no del panel. actionKey revisar_franja_horaria; ajuste_franja_horaria queda en lib/ads/plan.ts solo para propuestas antiguas ya guardadas.',
    tables: ['ads_plan_data', 'ads_plan_items', 'ads_campaigns', 'ads_daily_campaign', 'ads_change_events']
  },
  {
    id: 'ads-piloto-hoy',
    lane: 'Decidir',
    name: 'Lo del piloto de Ads en Hoy → «Por hacer» (ADS-17-HOY)',
    description:
      'Dentro de la banda «Tareas» de Hoy (no es un bloque nuevo): «Por aprobar» con las mismas tarjetas de Mi cabina y Para ti, y «Por verificar» con lo que ya hizo la herramienta. Tres filas de cada a la vista, el resto plegado y paginado (`pa`, `pv`). Sin piloto asignado, solo administración ve la línea «Asignar piloto». En «Lotes», los lotes con negativas aprobadas sin aplicar, aunque no quede nada por aprobar. Aprobar no escribe en Google Ads: las negativas se aplican en Términos con su confirmación.',
    status: 'in_progress',
    file: 'lib/ads/pilot-inbox.ts',
    when: 'Al abrir Hoy en la vista «hacer».',
    ai: 'Nada.',
    code: 'Reglas puras en lib/ads/pilot-inbox.ts (pilotAccess: lo ve el piloto titular o suplente o administración, siempre con «edit»; splitPilotCards: sin duplicar «Tareas por aprobar»; withPilotBands: «Ir a» sin cifras inventadas si una lectura falla). La página une la bandeja de Operaciones en app/(dashboard)/dashboard/ads/_piloto/ (un módulo no importa a otro). Solo lee: no barre verificaciones ni crea tarjetas trampa. Decidir y verificar son las acciones de siempre, con permiso y familia comprobados en el servidor. Lotes por aplicar: una consulta agrupada por tenant (approvedUnappliedLots).',
    tables: ['ads_term_batches', 'ads_term_proposals', 'ads_accounts']
  },
  {
    id: 'ads-avisos-terminos',
    lane: 'Avisar',
    name: 'Los avisos de términos llevan a Términos de su cuenta (ADS-17-AVISOS)',
    description:
      'El término que se come el gasto (9) y el lote (10) se trabajan en Términos de su cuenta, no en Hoy. Su aviso, su línea del parte y su línea agrupada llevan el enlace a Términos (vista «Lote») o, sin BASE_URL, el camino en palabras. El parte ya no promete el lote: el lote va por su canal propio y no cuenta para encender el parte en el día de la cuenta real; entra en su lugar el término que se come el gasto.',
    status: 'in_progress',
    file: 'lib/ads/terms.ts',
    when: 'Al componer cada aviso, el parte y los avisos agrupados.',
    ai: 'Nada.',
    code: 'termFindingPath y termFindingUrl (lib/ads/terms.ts): la cuenta sale del accountId de la fila, nunca de la evidencia; solo http o https. Uso en lib/ads/alerts.ts; PARTE_KINDS y OUTSIDE_PARTE_KINDS en lib/ads/dia-cero-rules.ts. No cambia el reparto ni el modo sombra.',
    tables: ['ads_findings']
  },
  {
    id: 'ads-pantallas-compactas',
    lane: 'Ver',
    name: 'Planificación, Términos, Acuerdo, Mes y resto en listas compactas (ADS-17-PLAN, TERMINOS y RESTO)',
    description:
      'Planificación: cada sección es una lista compacta con impacto, riesgo, estado y siguiente acción por fila; respuestas agrupadas en «Registrar como hecho», «Aplazar» y «Descartar». Acuerdo: lectura del vigente arriba y edición por grupos plegables con el guardado siempre a la vista. Mes: el cierre a la vista y lo de consulta plegado con resumen. Términos: tabla paginada y de altura acotada con filtros, revisión múltiple con «Deshacer» y una franja con el siguiente paso. Ajustes, Avisos y tareas, Calibración, Escrituras, Aprendizaje y Leads: tablas largas con altura acotada y cabecera fija, y lo cerrado plegado con su recuento.',
    status: 'in_progress',
    file: 'app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-rows.ts',
    when: 'Al abrir esas pantallas.',
    ai: 'Nada.',
    code: 'Solo presentación: mismas acciones, guards y respuestas de antes. Planificación no ejecuta nada en Google Ads; todo se aplica a mano. En Términos, «Aplicar» sigue con «Preparar» y «Confirmar» (apply-section.tsx), y el motivo de no poder aplicar se dice arriba, sin permisos nuevos. En cuentas simuladas no se invita a pegar ni a abrir Google Ads.',
    tables: []
  },
  // --- ADS-17, integraciones y laboratorio (17 dic 2026; ADS-17-MAPA documenta lo que hay en la copia de trabajo). ------
  // Todo «in_progress»: código local sin revisión de Codex, sin pruebas en Docker y sin uso con una cuenta o subcuenta real.
  // Ninguna pieza escribe en Google Ads ni en GoHighLevel. Guía de alta: docs/ads/ALTA-GHL-ADS.md.
  {
    id: 'ads-ghl-formularios',
    lane: 'Conectar',
    name: 'GoHighLevel: qué formulario entra en Ads y a qué cuenta (ADS-17-GHL)',
    description:
      'Leads → cliente → bloque de GoHighLevel. La lista de formularios de la subcuenta (lectura con forms.readonly, paginada) y, por formulario, la cuenta de Ads y, si se quiere, la campaña. La simulación con envíos sintéticos enseña qué entraría, a qué cuenta y por qué, sin guardar ni llamar a nadie. Estados: desconectado, error, sin configurar (Ads ingiere como antes) y configurado (solo entran los formularios asignados). Los formularios asignados que ya no existen siguen valiendo para envíos antiguos. Sin cliente real: ejemplo ficticio.',
    status: 'in_progress',
    file: 'lib/ads/ghl/rules.ts',
    when: 'Al abrir Leads del cliente (lee lo guardado), al pulsar «Actualizar formularios» (lee GoHighLevel) y «Guardar reparto»; la simulación, al cambiar el borrador.',
    ai: 'Nada.',
    code: 'El núcleo sigue guardando TODOS los envíos en client_leads; el reparto solo decide qué pasa a ads_lead_links (decideIngest dentro del sumidero de lead-store.ts). El reparto vive en client_connections.detail.formRouting.ads con versión (concurrencia optimista: si otra persona guardó antes, «recarga»); el núcleo comprueba que el formulario es de la subcuenta (lib/core/connections.ts: saveGhlFormRouting, refreshGhlForms; lib/core/leads-rules.ts: collectGhlForms, hasta 500) y Ads que la cuenta y la campaña son del cliente. Rotar el token de la misma subcuenta conserva el reparto; cambiar de subcuenta lo descarta. La campaña sale de kj_cid / utm_campaign; la fijada en el formulario solo con evidencia de clic de Google. Ver con «view», actualizar con «edit», guardar con «admin» (lib/ads/ghl/actions.ts). Nunca salen token, id de subcuenta, contactos ni identificadores de clic. Sin verificar: paginación de /forms/ por encima de 50.',
    tables: ['ads_lead_links', 'client_connections', 'client_leads', 'ads_accounts', 'ads_campaigns']
  },
  {
    id: 'ads-ghl-etapas-recepcion',
    lane: 'Descargar',
    name: 'Etapas nativas de GoHighLevel: recepción firmada o con secreto (ADS-17-HOOK)',
    description:
      'Ruta POST /api/ads/ghl/events para que GoHighLevel avise del cambio de etapa de una oportunidad con sus workflows nativos. APAGADA salvo ADS_GHL_EVENTS_ENABLED=1 (si no, 404). Dos canales, elegidos por la cabecera: app de Marketplace con firma Ed25519 (X-GHL-Signature) verificada con la clave pública oficial, o acción «Webhook» de un workflow con «Authorization: Bearer» y un secreto propio de cada cliente. Solo guarda el evento: no escribe en GoHighLevel ni en Google Ads. Ninguna subcuenta real configurada.',
    status: 'in_progress',
    file: 'lib/ads/stages/webhook.ts',
    when: 'Cuando GoHighLevel envía un evento (si la ruta está encendida).',
    ai: 'Nada.',
    code: 'Cuerpo ≤ 64 KB leído como flujo; solo JSON. Si hay firma, solo cuenta la firma (la RSA antigua X-WH-Signature no se acepta; la clave Ed25519 antigua solo hasta el 21 dic 2026 07:30 UTC). Workflow: JSON cerrado (locationId, pipelineId, stageId, opportunityId, eventId, occurredAt con zona, status; submissionId y contactId opcionales), fecha exacta ≤ 5 min al futuro y ≤ 180 días atrás. Marketplace: OpportunityCreate, StageUpdate y StatusUpdate; dateAdded no se usa, la hora es la de recepción («observed»). El cliente sale de la subcuenta en el almacén, nunca de la URL. Respuestas sin eco del cuerpo; registros con canal y tipo de error. PENDIENTE: la ruta importa lib/ads/stages/store.ts (ingestStageEvent), que aún no existe en esta copia; hasta que exista, no compila. Sin verificar contra GoHighLevel real: firma byte a byte, campos de StatusUpdate y webhookId.',
    tables: ['ads_ghl_stage_events', 'ads_ghl_stage_secrets']
  },
  {
    id: 'ads-ghl-etapas-modelo',
    lane: 'Vigilar',
    name: 'Etapas por cliente: configuración, secreto en hash y recorrido (ADS-17-MODEL, ADS-17-STORE)',
    description:
      'Por cliente y embudo, qué etapas de GoHighLevel cuentan como paso, «cualificado» o «venta» (no hay embudo fijo: se mapea el de cada cliente). Del secreto del workflow solo se guarda su hash; uno activo por cliente, revocable. De cada evento, lo mínimo y seudonimizado: sin contacto, sin subcuenta y sin id de oportunidad en claro, con fecha de caducidad. El informe del recorrido (stageReport) da conversiones entre etapas y bloqueos sin identificadores personales; si llegan eventos de más de una subcuenta, se bloquea en vez de sumar clientes. Demostración ficticia con stageDemo. Nada cambia la marca de los leads ni sube nada a Google.',
    status: 'in_progress',
    file: 'lib/ads/stages/model.ts',
    when: 'Al guardar la configuración y al leer el informe; los eventos, al llegar por la recepción.',
    ai: 'Nada.',
    code: 'Migración aditiva 0115 (tres tablas nuevas, sin tocar las existentes): ads_ghl_stage_configs (único por tenant, cliente y embudo; steps jsonb, enabled falso por defecto, versión), ads_ghl_stage_secrets (secret_hash de 64 caracteres; índice único del activo por cliente donde revoked_at es nulo) y ads_ghl_stage_events (opportunity_key, event_key y content_key de 64; estado open/won/lost/abandoned; time_source exact/observed; auth_kind signed/workflow; match exacto/heredado/sin_envio/no_encontrado/ambiguo con enlace opcional a ads_lead_links; únicos por contenido y por evento; expires_at indexado). Validación pura: validateStageConfig (≤ 30 etapas), validateStageEvent, deduplicación por eventId o por contenido. El almacén y la pantalla de configuración no están en esta copia. Sin verificar: algoritmo exacto del hash y la caducidad (los fija el almacén).',
    tables: ['ads_ghl_stage_configs', 'ads_ghl_stage_secrets', 'ads_ghl_stage_events', 'ads_lead_links']
  },
  {
    id: 'ads-oportunidades',
    lane: 'Vigilar',
    name: 'Oportunidades del CRM: calidad y cierre por cohorte (ADS-17-OPORT; T11, T31, T32)',
    description:
      'Instantánea de las oportunidades del cliente desde tres fuentes alternativas: GoHighLevel en solo lectura (reutiliza el token ya guardado; sin el permiso de oportunidades, «sin permiso»), un CSV anonimizado leído en memoria (rechaza columnas de datos personales y filas con algo que parezca correo o teléfono) o datos simulados. Cruza cada oportunidad con su envío de formulario (único, ambiguo, sin envío o sin cruzar), da la curva de cualificación por días, la tasa de cierre y el árbitro de leads del negocio por mes. Apagado por defecto (OPPORTUNITIES_ENABLED_BY_DEFAULT = false). La vista de pantalla existe (opportunities-view.tsx) pero no está montada en Leads.',
    status: 'in_progress',
    file: 'lib/ads/opportunities/source.ts',
    when: 'Bajo petición, si alguien lo enciende; no hay tarea periódica.',
    ai: 'Nada.',
    code: 'La etapa de GoHighLevel es la ACTUAL con su fecha de entrada: una etapa anterior solo tiene cota («antes de…»), nunca fecha exacta; la venta usa el cambio de estado a «won»; updatedAt no se usa. Cruce: envío hasta 30 días antes del alta y 1 h después. Curva con ≥ 10 eventos de fecha exacta. A la pantalla, referencias opacas (O1, O2…), como mucho 500 filas, sin ids externos ni datos personales. Quien llama comprueba «view». No escribe en ninguna tabla. Sin verificar: nombre exacto del permiso de oportunidades en Private Integrations.',
    tables: ['client_connections', 'clients']
  },
  {
    id: 'ads-cohortes-crm',
    lane: 'Ver',
    name: 'Cohortes del CRM y árbitro del negocio en Leads (ADS-17-CRM; T11, T31)',
    description:
      'Leads → cliente: por mes del lead, cuántos se cualificaron y vendieron y en cuántos días (curva de madurez), con los meses que aún no han madurado marcados; y el árbitro de leads del negocio por mes con llamadas y WhatsApp que se pegan como texto agregado (se valida y NO se guarda). Hay simulación con parámetros. Necesita la calidad del lead habilitada y el cliente autorizado (si no, dice por qué).',
    status: 'in_progress',
    file: 'lib/ads/cohorts/data.ts',
    when: 'Al abrir Leads del cliente.',
    ai: 'Nada (cuentas).',
    code: 'Reglas puras en lib/ads/cohorts/rules.ts; lectura por tenant Y cliente, sin llamar a Google ni al CRM; al navegador solo agregados (sin ids de lead, identificadores de clic ni personas). Acciones getCrmCohortsAction, previewCrmCohortImportAction y simulateCrmCohortsAction (lib/ads/cohorts/actions.ts).',
    tables: ['ads_lead_links', 'ads_lead_clients', 'client_leads', 'clients', 'ads_daily_conversion', 'ads_conversion_actions']
  },
  {
    id: 'ads-embudo-ga4',
    lane: 'Descargar',
    name: 'Embudo después del clic con GA4 por página (LAN-07, T39; ADS-17-GA4)',
    description:
      'Dentro de «ads.planificar»: por página de destino, clics de Ads frente a sesiones de Búsqueda de pago de GA4 y los eventos form_start y form_submit por separado, 90 días. Con la propiedad de Analytics de la ficha de ESE cliente. Si la fuente de Analytics del núcleo no ofrece informes por página, o la ficha no tiene propiedad, LAN-07 queda «sin comprobar» y la planificación sigue. En simulado, GA4 simulado y determinista. Sin uso con una propiedad real.',
    status: 'in_progress',
    file: 'lib/ads/funnel/rules.ts',
    when: 'En cada revisión de planificación (lectura semanal, como el resto de «ads.planificar»).',
    ai: 'Nada.',
    code: 'runReport de la fuente de métricas del núcleo (MetricSourceReportExtension en lib/core/capabilities.ts; la implementa lib/agentes/metrics.ts con listas autorizadas): Ads no importa lib/agentes. Páginas de 2.000 filas, como mucho 5; páginas con < 10 sesiones van a «otras»; ≤ 150 por cuenta. Rutas saneadas (sin dominio ni parámetros; segmentos sensibles fuera, lib/ads/funnel/privacy.ts). Se guarda como tipo «embudo»; un fallo de GA4 va al registro de errores como «aviso». Apagado en cuentas de poco volumen (LOW_VOLUME_CAPS). Solo lectura.',
    tables: ['ads_plan_data', 'ads_plan_items', 'client_assets']
  },
  {
    id: 'ads-recorrido-medicion',
    lane: 'Ver',
    name: 'Recorrido de la medición: del clic al CRM, por etapas (ADS-17-TAGS; T04, T06, T09, T10)',
    description:
      'Cuenta → Resumen → auditoría, plegado. Estado por etapa (consentimiento, GTM, formulario, GoHighLevel, GA4, duplicados, gclid, CRM): probado a mano, detectado por un control actual o «sin comprobar» (nunca «bien» por defecto). Simulador de escenarios que razona sin leer ni enviar nada, y evidencia a mano con Tag Assistant que se limpia de datos personales, se queda en la pantalla y se puede copiar.',
    status: 'in_progress',
    file: 'lib/ads/trace/evidence.ts',
    when: 'Al abrir la auditoría de la cuenta.',
    ai: 'Nada.',
    code: 'Puro y apto para el navegador (lib/ads/trace/*): traceStatus ignora señales de otra cuenta; signalsFromAudit traduce los controles de la auditoría (TRACE_CONTROL_STAGE). Evidencia manual con caducidad (TRACE_EVIDENCE_MAX_DAYS) y nota acotada. Sin acciones de servidor ni red: no cambia nada en Google Ads, la web ni el CRM. La prueba de punta a punta real sigue siendo manual (no se envía ningún formulario).',
    tables: ['ads_audit_items']
  },
  {
    id: 'ads-datos-desgloses',
    lane: 'Ver',
    name: 'Datos: tabla por dispositivo y llamadas o formularios por franja (ADS-17-DATOS18; T36, T12, T13)',
    description:
      'Datos → «Por campaña»: tabla por dispositivo con filtro de red, cobertura y una regla de evidencia (intervalos de Wilson, mínimos de conversiones) que dice cuándo la diferencia no basta; con CSV. Datos → «Por horas»: llamadas y formularios separados por franja a partir de un CSV que la persona descarga de Google Ads y abre en el navegador (no se sube ni se guarda), contrastado con lo guardado. Describe, no recomienda.',
    status: 'in_progress',
    file: 'lib/ads/breakdown/data.ts',
    when: 'Al abrir Datos en «Por campaña» o «Por horas».',
    ai: 'Nada.',
    code: 'Lecturas por tenant y cuenta de lo ya descargado (campaña × dispositivo × red por día, acciones de conversión clasificadas en llamada, formulario u otra); sin llamadas a Google; a la página solo cifras agregadas. Reglas puras en lib/ads/breakdown/device.ts y hour-action.ts (CSV con tope de tamaño y filas). Si una lectura falla, la vista lo dice y el resto de Datos sigue. Ver con «view».',
    tables: ['ads_daily_segment', 'ads_daily_campaign', 'ads_daily_conversion', 'ads_conversion_actions', 'ads_campaigns']
  },
  {
    id: 'ads-subastas',
    lane: 'Ver',
    name: 'Competidores en la subasta desde el CSV de Google Ads (ADS-17-SUBASTAUI; T17, T19, T25)',
    description:
      'Cuenta → Resumen → Visibilidad, plegado. La API no devuelve las Estadísticas de subastas: la persona descarga el CSV en Google Ads y lo abre aquí. Lectura y señales (competidor nuevo, cifras «< 10 %» tal cual) en el navegador: sin acciones de servidor, sin red, sin guardar. Al salir de la pantalla desaparece. Ejemplo sintético con dominios .example.',
    status: 'in_progress',
    file: 'lib/ads/lab/auctions.ts',
    when: 'Cuando una persona abre un CSV en la pantalla.',
    ai: 'Nada.',
    code: 'parseAuctionCsv y analyzeAuctions (puros, con límites AUCTION_LIMITS). No recibe datos del servidor, así que no puede mezclar cuentas ni clientes. El laboratorio tiene además importAuctionReport para guardarlo (tipo «lab_subastas»), sin pantalla montada.',
    tables: []
  },
  {
    id: 'ads-laboratorio',
    lane: 'Aprender',
    name: 'Laboratorio: pruebas por semanas alternas, experimentos y rentabilidad por servicio (ADS-17-LAB; T19, T26, T42, T48, T50)',
    description:
      'Registrar y evaluar pruebas manuales: semanas alternas (marca, socios, remarketing), experimentos nativos de Google y pruebas de anuncios, con diseño, fechas, métrica y veredicto honesto («no concluyente» con poco volumen); simulación previa del tamaño necesario. Rentabilidad por servicio para topes de CPL y mezcla de servicios (T26). El cuerpo para la API de Google es solo una vista previa (sendable: false). Las acciones existen; el panel (lab-experiments.tsx) no está montado en ninguna pantalla.',
    status: 'in_progress',
    file: 'lib/ads/lab/service.ts',
    when: 'Cuando una persona simula, guarda o apunta resultados.',
    ai: 'Nada (estadística: comparación de Poisson y de proporciones).',
    code: 'Sin migración: guarda en ads_plan_data con tipos propios «lab_subastas», «lab_experimentos» y «lab_rentabilidad», separados por cliente dentro de la fila (si la cuenta cambia de cliente, lo anterior ni se enseña ni se pierde) y con bloqueo de fila al escribir. Acciones con permiso (lib/ads/lab/actions.ts): «view» leer, simular y vista previa; «edit» guardar y apuntar. Nada escribe en Google Ads.',
    tables: ['ads_plan_data', 'ads_campaigns']
  },
  {
    id: 'ads-guia-manual',
    lane: 'Ver',
    name: 'Planificación → «Manual de técnicas»: la guía operativa (ADS-17-GUIA)',
    description:
      'Botón «Manual de técnicas» en la barra de Planificación: las 54 técnicas de docs/ads/OPTIMIZACION-PPC.md (T01-T53 y T13 bis) como lista compacta y filtrable. Cada fila dice si la revisión vigente trae evidencia (mirar, revisado, sin comprobar, apagada, sin elemento, sin revisión, en otro panel o manual) y, al abrirla, los pasos, enlaces internos y una preparación manual para copiar.',
    status: 'in_progress',
    file: 'lib/ads/guidance/evaluate.ts',
    when: 'Al pulsar «Manual de técnicas» en Planificación.',
    ai: 'Nada.',
    code: 'Catálogo en lib/ads/guidance/catalog.ts; enlaces en lib/ads/guidance/links.ts, solo rutas del módulo (Hoy, Diagnóstico de caídas, Resumen y su revisión, Porqué, Rendimiento, Datos, Términos, las cinco vistas de Planificación, Mes, Acuerdo, Leads, Leads · guía y Aprendizaje); con un id de cuenta que no es UUID, no se arma el enlace. Solo usa lo que la pantalla ya recibe. Los botones copian o enlazan; nada escribe.',
    tables: []
  },
  {
    id: 'ads-ensayo-ejecucion',
    lane: 'Escribir',
    name: 'Ensayar un cambio: motor de ejecución simulado (ADS-17-EXEC, EXECUI, TRANSPORT)',
    description:
      'Planificación (vistas «margen» y «dinero», solo con «edit»), plegado «Ensayar un cambio»: para 14 técnicas (presupuesto, CPC, redes, tipo de zona, objetivo de CPA, zonas, dispositivo, horario, conversión principal, exclusión de datos) enseña antes y después, operaciones, riesgo, cómo volver atrás y la deriva desde la foto. Con la cuenta guardada o con un ejemplo ficticio. Por defecto todo sale en modo «manual» (pasos para hacerlo a mano). NO escribe en Google Ads: el transporte por defecto está bloqueado y el vivo no está autorizado (LIVE_TRANSPORT_AUTHORIZED = false).',
    status: 'in_progress',
    file: 'lib/ads/execution/engine.ts',
    when: 'Al abrir Planificación y al pulsar «Ensayar». El bloque Practicar optimizaciones ofrece 65 ejemplos ficticios. Guarda las revisiones por usuario solo en cuentas simuladas con cliente mediante exercise-actions.ts.',
    ai: 'Nada.',
    code: 'Foto desde lo guardado, por organización y cuenta (lib/ads/preview/load.ts), sin llamar a Google; al navegador, referencias opacas sin ids ni customerId. Motor puro (previewChange, prepareRevert, detectDrift); paso máximo por técnica (MAX_STEP_PCT) y tope de operaciones y campañas; límites del acuerdo (presupuesto máximo, CPL máximo). Una forma de operación solo podría salir «api» si figura verificada para v26 en la compatibilidad (por defecto, ninguna). Confirmación de un solo uso con clave de idempotencia (confirm.ts) y transporte inyectable (adapter.ts): simulado en pruebas; lib/ads/transport/ prepara validateOnly → mutate con lista blanca, pero createLiveRestTransport devuelve siempre «bloqueado». Las únicas escrituras reales siguen siendo las del paquete C (write-rules.ts). Sin verificar: nombres de campos v26.',
    tables: ['ads_accounts', 'ads_campaigns', 'ads_budgets', 'ads_plan_items', 'ads_plan_reviews', 'ads_pilot_exercises']
  }
];
