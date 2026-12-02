// Módulo Google Ads · rediseño (E3 segunda parte, 2 dic 2026, docs/ads/REDISENO-ADS.md §9): la explicación de cada tipo de
// hallazgo con el formato «Qué pasa · Por qué importa · Qué hacer · Dónde». «Qué pasa» es el título del hallazgo y «Dónde»
// sus líneas de evidencia; aquí van «Por qué importa» (una o dos frases, para quien aprende) y «Qué hacer» (pasos a mano en
// Google Ads o con el cliente, en orden). Puro y sin servidor. Textos propios, pensados para lead gen local.
import type { FindingKind } from '@/lib/ads/finding-rules';

export type FindingGuide = { why: string; steps: string[] };

export const FINDING_GUIDE: Record<FindingKind, FindingGuide> = {
  cuenta_no_sirve: {
    why: 'Si la cuenta no puede mostrar anuncios, no entra ningún lead: cada hora parada es negocio perdido para el cliente.',
    steps: [
      'Abre la cuenta en Google Ads y mira el aviso rojo de arriba (facturación, verificación del anunciante o suspensión).',
      'Si es un pago rechazado o una tarjeta caducada, avisa hoy al cliente: solo él puede cambiar el método de pago.',
      'Si es una suspensión o una verificación, sigue el enlace del aviso y anota en la herramienta la fecha en que lo pides.'
    ]
  },
  rechazo_con_gasto: {
    why: 'Un grupo con gasto y sin ningún anuncio aprobado deja de captar justo donde más se invierte; Google tampoco aprende.',
    steps: [
      'En Google Ads → Anuncios, filtra por «Rechazado» y abre el motivo de la política.',
      'Corrige el texto o la URL (o pide la revisión si crees que es un error) y comprueba que queda al menos un anuncio aprobado por grupo.',
      'Si afecta a una palabra clave, revisa si el término está prohibido en el sector y quítala o cambia su concordancia.'
    ]
  },
  landing_caida: {
    why: 'Se está pagando por clics que llegan a una página que no carga: dinero perdido y, además, Google baja la calidad del anuncio.',
    steps: [
      'Abre la URL en el navegador y en el móvil para confirmar el fallo.',
      'Avisa a quien lleva la web (o al cliente) con la URL y el error; mientras tanto, valora pausar la campaña o cambiar la URL final.',
      'Cuando vuelva, comprueba que el formulario envía y que llega el lead.'
    ]
  },
  campana_parada_desbocada: {
    why: 'Una campaña que deja de salir corta los leads de golpe; una que gasta muy por encima de lo normal sin convertir se come el presupuesto del mes.',
    steps: [
      'En Google Ads → Campañas, mira el estado y la columna «Estado» de la estrategia de puja (limitada, aprendiendo).',
      'Si está parada: revisa presupuesto agotado, programación horaria, aprobaciones y facturación.',
      'Si está desbocada: mira el historial de cambios del día y los términos de búsqueda de hoy; baja el presupuesto o pausa si no hay explicación.'
    ]
  },
  lead_no_llega: {
    why: 'Google cuenta formularios pero el cliente no los recibe: para él, los anuncios «no funcionan» aunque las cifras digan lo contrario.',
    steps: [
      'Haz una prueba: rellena el formulario de la web y comprueba si llega al CRM o al correo del cliente.',
      'Si no llega, avisa a quien lleva la web o el CRM con la hora de la prueba.',
      'Pregunta al cliente si ha recibido leads estos días por otra vía (teléfono, WhatsApp) para no dar por perdidos los que sí llegaron.'
    ]
  },
  pausado_aportaba: {
    why: 'Algo pausado traía una parte importante de los leads; si nadie lo decidió a propósito, se está perdiendo negocio sin darse cuenta.',
    steps: [
      'Mira en el historial de cambios quién lo pausó y cuándo.',
      'Si fue por error o ya no hay motivo, reactívalo; si fue el cliente, confirma con él si quiere mantenerlo así.'
    ]
  },
  llamadas: {
    why: 'En negocio local muchas ventas entran por teléfono: si las llamadas caen a cero o nadie las coge, se pierden los clientes más calientes.',
    steps: [
      'Llama al número del anuncio y comprueba que suena y que contesta alguien.',
      'Revisa en Google Ads que el recurso de llamada y el número de desvío siguen activos y bien medidos.',
      'Si nadie coge a ciertas horas, propón al cliente ajustar la programación de las llamadas a su horario real.'
    ]
  },
  ritmo_gasto: {
    why: 'Si el gasto va muy por encima, el presupuesto se acaba antes de fin de mes; si va muy por debajo, se dejan leads sin captar con el dinero acordado.',
    steps: [
      'Compara el gasto del mes con lo acordado (pestaña Acuerdo) y la proyección.',
      'Ajusta los presupuestos diarios de las campañas para cerrar el mes en lo pactado.',
      'Si se agota antes de las 14:00, valora subir presupuesto en la campaña que mejor convierte antes que en las demás.'
    ]
  },
  termino_come_gasto: {
    why: 'Una búsqueda nueva que no tiene que ver con el negocio puede llevarse buena parte del gasto del día sin traer ni un lead.',
    steps: [
      'Mira el término en la pestaña Términos y decide si encaja con lo que vende el cliente.',
      'Si no encaja, añádelo como negativa (exacta o de frase) en la campaña o en la lista de negativas.'
    ]
  },
  lote_terminos: {
    why: 'Revisar los términos cada semana evita pagar por búsquedas que nunca convierten y descubre búsquedas buenas que aún no son palabra clave.',
    steps: ['Abre el lote en la pestaña Términos y decide grupo a grupo: aprobar como negativa, proteger o dejar en observación.']
  },
  cambio_ajeno: {
    why: 'Alguien que no es la agencia (el cliente, Google o una automatización) ha cambiado algo con gasto: puede explicar un cambio de resultados.',
    steps: [
      'Mira en el historial de cambios qué se cambió exactamente y quién.',
      'Si fue una recomendación aplicada por Google, valora desactivar las recomendaciones automáticas.',
      'Si fue el cliente, confirma con él que era su intención y anótalo.'
    ]
  },
  medicion_rota: {
    why: 'Si la conversión deja de contarse (o cuenta de más), Google puja a ciegas y todas las demás cifras de la cuenta dejan de ser fiables.',
    steps: [
      'Haz una conversión de prueba (formulario o llamada) y comprueba en Google Ads → Conversiones que aparece en las próximas horas.',
      'Revisa la etiqueta en la web (Tag Assistant) y si alguien ha cambiado la web o el formulario hace poco.',
      'Hasta que esté arreglada, no saques conclusiones de CPL ni toques pujas.'
    ]
  },
  caida_leads: {
    why: 'Los leads han caído o el CPL ha subido más de lo normal; el diagnóstico propone la causa más probable con su evidencia.',
    steps: ['Abre el hallazgo y lee la causa y la evidencia; comprueba en Google Ads lo que dice «Lo que no he podido mirar».', 'Actúa sobre la causa (no sobre el síntoma) y anota qué hiciste.']
  },
  lanzamiento: {
    why: 'Una campaña nueva que no arranca en sus primeros días no aprende y retrasa los resultados que espera el cliente.',
    steps: [
      'Revisa aprobaciones, presupuesto, segmentación geográfica y que las palabras clave tengan volumen.',
      'Si tiene impresiones pero no conversiones, comprueba la página de destino y la medición antes de cambiar pujas.'
    ]
  },
  fuente_sin_datos: {
    why: 'Es un problema nuestro, no de la cuenta: sin datos al día, la herramienta no puede vigilarla.',
    steps: ['Avisa a Enric (Ajustes → Avanzado o el chat de Sistema). No saques conclusiones de esta cuenta hasta que vuelvan los datos.']
  }
};
