// Módulo Google Ads · rediseño (E3 segunda parte, 2 dic 2026, docs/ads/REDISENO-ADS.md §9): la explicación de cada tipo de
// hallazgo con el formato «Qué pasa · Por qué importa · Qué hacer · Dónde». «Qué pasa» es el título del hallazgo y «Dónde»
// sus líneas de evidencia; aquí van «Por qué importa» (una o dos frases, para quien aprende) y «Qué hacer» (pasos a mano en
// Google Ads o con el cliente, en orden). Puro y sin servidor. Textos propios, pensados para lead gen local.
import type { FindingKind } from '@/lib/ads/finding-rules';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type FindingGuide = { why: string; steps: string[] };

export const FINDING_GUIDE: Record<FindingKind, FindingGuide> = {
  cuenta_no_sirve: {
    why: 'Si la cuenta no puede mostrar anuncios, no entra ningún lead: cada hora parada es negocio perdido para el cliente.',
    steps: [
      'Abre la cuenta en Google Ads y mira el aviso rojo de arriba (facturación, verificación del anunciante o suspensión).',
      'Si es un pago rechazado o una tarjeta caducada, hay que avisar hoy al cliente: solo él puede cambiar el método de pago.',
      'Si es una suspensión o una verificación, se resuelve desde el enlace del aviso. Anota la fecha en que se pide.'
    ]
  },
  rechazo_con_gasto: {
    why: 'Un grupo con gasto y sin ningún anuncio aprobado deja de captar justo donde más se invierte; Google tampoco aprende.',
    steps: [
      'En Google Ads → Anuncios, filtra por «Rechazado» y abre el motivo de la política.',
      'Corrige el texto o la dirección, o pide la revisión si crees que es un error. Cada grupo debe quedar con al menos un anuncio aprobado.',
      'Si afecta a una palabra clave, revisa si el término está prohibido en el sector y quítala o cambia su concordancia.'
    ]
  },
  landing_caida: {
    why: 'Si la página no carga, se paga por clics que no sirven. Google también puede bajar la calidad del anuncio.',
    steps: [
      'Abre la dirección en el navegador y en el móvil para confirmar el fallo.',
      'Si no carga, avisa a quien lleva la web con la dirección y el error. No toques la campaña: pausarla lo decide el responsable.',
      'Cuando vuelva, comprueba que el formulario envía y que llega el lead.'
    ]
  },
  campana_parada_desbocada: {
    why: 'Una campaña que deja de salir corta los leads de golpe. Una que gasta muy por encima de lo normal se come el presupuesto del mes.',
    steps: [
      'En Google Ads → Campañas, mira el estado y la columna «Estado» de la estrategia de puja (limitada, aprendiendo).',
      'Si está parada: revisa presupuesto agotado, programación horaria, aprobaciones y facturación.',
      'Si está desbocada: mira el historial de cambios y las búsquedas de hoy. Si no hay explicación, propón al responsable bajar el presupuesto o pausarla.'
    ]
  },
  lead_no_llega: {
    why: 'Si los formularios que cuenta Google no le llegan al cliente, para él los anuncios no funcionan.',
    steps: [
      'Haz una prueba: rellena el formulario de la web y comprueba si llega al CRM o al correo del cliente.',
      'Si no llega, avisa a quien lleva la web o el CRM con la hora de la prueba.',
      'Pregunta al cliente si ha recibido leads estos días por otra vía, como el teléfono o WhatsApp.'
    ]
  },
  pausado_aportaba: {
    why: 'Algo pausado traía una parte importante de los leads. Si nadie lo decidió a propósito, se está perdiendo negocio.',
    steps: [
      'Mira en el historial de cambios quién lo pausó y cuándo.',
      'Si fue por error, el responsable decide si se reactiva. Si fue el cliente, hay que confirmar con él si quiere mantenerlo así.'
    ]
  },
  llamadas: {
    why: 'En un negocio local muchas ventas entran por teléfono. Si nadie contesta, se pierden los clientes más decididos.',
    steps: [
      'Llama al número del anuncio y comprueba que suena y que contesta alguien.',
      'Revisa en Google Ads que el recurso de llamada y el número de desvío siguen activos y bien medidos.',
      'Si nadie coge a ciertas horas, propón al cliente ajustar la programación de las llamadas a su horario real.'
    ]
  },
  ritmo_gasto: {
    why: 'Si el gasto va muy por encima, el presupuesto se acaba antes de fin de mes. Si va muy por debajo, se quedan resultados sin conseguir.',
    steps: [
      'Compara el gasto del mes con lo acordado, en «Mes y presupuesto».',
      'Prepara los presupuestos diarios que cierran el mes en lo pactado y que los revise el responsable.',
      'Si se agota antes de las 14:00, valora subir presupuesto en la campaña que mejor convierte antes que en las demás.'
    ]
  },
  termino_come_gasto: {
    why: 'Una búsqueda nueva que no tiene que ver con el negocio puede llevarse buena parte del gasto del día sin traer ni un lead.',
    steps: [
      'Mira la búsqueda en «Búsquedas» y decide si encaja con lo que vende el cliente.',
      'Si no encaja, propón excluirla. La exclusión la confirma el responsable.'
    ]
  },
  lote_terminos: {
    why: 'Revisar las búsquedas cada semana evita pagar por las que nunca convierten y descubre las buenas que aún no son palabra clave.',
    steps: ['Abre «Búsquedas» y decide familia a familia: excluirla o dejarla como está.']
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
    why: 'Si la conversión no se cuenta bien, Google puja a ciegas. Tampoco te puedes fiar de las demás cifras de la cuenta.',
    steps: [
      'Haz una conversión de prueba (formulario o llamada) y comprueba en Google Ads → Conversiones que aparece en las próximas horas.',
      'Revisa la etiqueta en la web (Tag Assistant) y si alguien ha cambiado la web o el formulario hace poco.',
      'Hasta que esté arreglada, no saques conclusiones del coste por lead ni toques pujas.'
    ]
  },
  caida_leads: {
    why: 'Los leads han caído o el coste por lead ha subido más de lo normal. El diagnóstico propone la causa más probable y sus pruebas.',
    steps: ['Lee la causa y sus pruebas. Comprueba en Google Ads lo que Brain dice que no ha podido mirar.', 'Actúa sobre la causa (no sobre el síntoma) y anota qué hiciste.']
  },
  lanzamiento: {
    why: 'Una campaña nueva que no arranca en sus primeros días no aprende y retrasa los resultados que espera el cliente.',
    steps: [
      'Revisa aprobaciones, presupuesto, segmentación geográfica y que las palabras clave tengan volumen.',
      'Si tiene impresiones pero no conversiones, comprueba la página de destino y la medición antes de cambiar pujas.'
    ]
  },
  fuente_sin_datos: {
    why: 'Es un problema nuestro, no de la cuenta: sin datos al día, Brain no puede vigilarla.',
    steps: ['Avisa a Enric (Ajustes → Avanzado o el chat de Sistema). No saques conclusiones de esta cuenta hasta que vuelvan los datos.']
  }
};

/** Lo que cambia en una tienda online: ventas y pedidos en vez de leads, y ningún paso que pida rellenar un formulario. */
const GUIA_TIENDA: Partial<Record<FindingKind, Partial<FindingGuide>>> = {
  cuenta_no_sirve: { why: 'Si la cuenta no puede mostrar anuncios, no entra ninguna venta: cada hora parada es negocio perdido para el cliente.' },
  landing_caida: { steps: [...FINDING_GUIDE.landing_caida.steps.slice(0, 2), 'Cuando vuelva, comprueba que se puede añadir el producto al carrito y llegar al pago.'] },
  campana_parada_desbocada: { why: 'Una campaña que deja de salir corta las ventas de golpe. Una que gasta muy por encima de lo normal se come el presupuesto del mes.' },
  lead_no_llega: {
    why: 'El programa de clientes ha dejado de recibir altas. Sin ellas no se puede contrastar lo que cuenta Google.',
    steps: ['Revisa la conexión entre la tienda y el programa de clientes.', 'Si no funciona, avisa a quien lleva la web con el día en que se cortó.']
  },
  pausado_aportaba: { why: 'Algo pausado traía una parte importante de las ventas. Si nadie lo decidió a propósito, se está perdiendo negocio.' },
  termino_come_gasto: { why: 'Una búsqueda nueva que no tiene que ver con el negocio puede llevarse buena parte del gasto del día sin traer ni una venta.' },
  medicion_rota: {
    steps: [
      'Busca un pedido reciente que llegara desde un anuncio y comprueba en Google Ads → Conversiones que está, con su importe.',
      'Revisa la etiqueta en la página de confirmación del pedido (Tag Assistant) y si alguien ha cambiado la web hace poco.',
      'Hasta que esté arreglada, no saques conclusiones del coste por venta ni toques pujas.'
    ]
  },
  caida_leads: { why: 'Las ventas han caído o el coste por venta ha subido más de lo normal. El diagnóstico propone la causa más probable y sus pruebas.' }
};
/** La explicación con las palabras del tipo de cuenta. Contactos y sin tipo: la de siempre. Tipo de aviso desconocido: undefined. */
export function guiaDe(kind: string, tipo: TipoCuenta): FindingGuide | undefined {
  const base = FINDING_GUIDE[kind as FindingKind] as FindingGuide | undefined;
  return base && tipo === 'tienda' ? { ...base, ...GUIA_TIENDA[kind as FindingKind] } : base;
}
