// Módulo Google Ads · casos de oro (APR-06; investigación 4.8 y diseño §15.5). Sin importaciones: lo usan también las
// pantallas del navegador. El catálogo son los 27 casos del examen de aceptación del motor: antes de enviar un solo
// aviso, el agente tiene que detectar y explicar bien cada uno en datos históricos o simulados. Un caso de oro es un
// incidente con DESENLACE CONOCIDO (validado por el resultado o por alguien con más experiencia), no «lo que hizo el gestor».

export const GOLDEN_CASE_TYPES = ['acierto', 'falsa_alarma', 'se_escapo'] as const;
export type GoldenCaseType = (typeof GOLDEN_CASE_TYPES)[number];
export const GOLDEN_CASE_LABEL: Record<GoldenCaseType, string> = {
  acierto: 'Acierto (era verdad)',
  falsa_alarma: 'Falsa alarma',
  se_escapo: 'Se escapó (el motor no lo vio)'
};

/** Los 27 casos del examen (16 que la v1 fallaba o resolvía a medias, 10 que ya resolvía y el 27, «nuestra fuente cae»). */
export const GOLDEN_CATALOG: { ref: string; label: string; kinds: string[] }[] = [
  { ref: 'formulario_roto', label: 'El formulario se rompe de verdad (no envía)', kinds: ['lead_no_llega', 'landing_caida'] },
  { ref: 'lead_no_llega', label: 'El formulario envía pero el lead no llega al CRM ni al correo', kinds: ['lead_no_llega'] },
  { ref: 'pago_rechazado', label: 'Tarjeta caducada o pago rechazado', kinds: ['cuenta_no_sirve'] },
  { ref: 'no_coge_telefono', label: 'El cliente deja de coger el teléfono', kinds: ['llamadas'] },
  { ref: 'cliente_cambia', label: 'El cliente cambia cosas tras hablar con un comercial de Google', kinds: ['cambio_ajeno'] },
  { ref: 'competidor_entra', label: 'Entra un competidor con presupuesto', kinds: ['caida_leads'] },
  { ref: 'certificado_dominio', label: 'Certificado o dominio caducados', kinds: ['landing_caida'] },
  { ref: 'verificacion', label: 'Verificación del anunciante vencida', kinds: ['cuenta_no_sirve'] },
  { ref: 'vacaciones_no_reactivada', label: 'Campaña pausada por vacaciones y no reactivada', kinds: ['pausado_aportaba'] },
  { ref: 'cerrado_con_anuncios', label: 'Negocio cerrado en agosto con anuncios activos', kinds: ['pausado_aportaba'] },
  { ref: 'lanzamiento', label: 'Lanzamiento de campaña nueva que no arranca o gasta mal', kinds: ['lanzamiento'] },
  { ref: 'otra_cuenta', label: 'Otra campaña del propio cliente o de la agencia anterior', kinds: [] },
  { ref: 'numero_caducado', label: 'Número de seguimiento de llamadas caducado', kinds: ['llamadas'] },
  { ref: 'formularios_google', label: 'Formularios de Google que nadie descarga', kinds: ['lead_no_llega'] },
  { ref: 'redireccion_gclid', label: 'Redirección nueva que borra el identificador de clic', kinds: ['medicion_rota'] },
  { ref: 'leads_baratos', label: 'Leads baratos que no cualifican tras abrir amplia o AI Max', kinds: ['caida_leads'] },
  { ref: 'cambio_formulario', label: 'Cambio de formulario con el CRM vivo', kinds: ['medicion_rota'] },
  { ref: 'recomendaciones', label: 'Recomendaciones aplicadas solas', kinds: ['cambio_ajeno'] },
  { ref: 'web_caida', label: 'Web caída', kinds: ['landing_caida'] },
  { ref: 'rechazos', label: 'Anuncios rechazados', kinds: ['rechazo_con_gasto'] },
  { ref: 'termino_come', label: 'Un término se come el presupuesto', kinds: ['termino_come_gasto'] },
  { ref: 'etiqueta_duplicada', label: 'Etiqueta duplicada (doble conteo)', kinds: ['medicion_rota'] },
  { ref: 'spam', label: 'Spam en los formularios', kinds: [] },
  { ref: 'objetivo_google', label: 'Bajada de objetivo «porque lo pedía Google»', kinds: ['cambio_ajeno'] },
  { ref: 'agotado_manana', label: 'Presupuesto agotado a media mañana', kinds: ['ritmo_gasto'] },
  { ref: 'festivo_local', label: 'Festivo local', kinds: ['caida_leads'] },
  { ref: 'fuente_caida', label: 'Nuestra propia fuente se cae (API o CRM): «no comprobado», no «todo bien»', kinds: ['fuente_sin_datos'] }
];
