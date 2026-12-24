// Google Ads · cobertura operativa del manual (ADS-17-GUIA, 17 dic 2026). Las 54 técnicas de
// docs/ads/OPTIMIZACION-PPC.md (T01-T53 y T13 bis) como datos: qué regla real las respalda (capacidad de Planificación o
// control de la auditoría), pasos concretos, la acción segura dentro de la herramienta, cómo comprobar y cómo volver
// atrás. Donde la herramienta no tiene API ni regla, `manual` dice qué se hace fuera y cómo se sigue.
// Puro: sin base de datos, sin React y sin dependencias de servidor (lo usan un componente de cliente y las pruebas).
// Nada de aquí escribe en Google Ads ni autoriza hacerlo: todo cambio en la cuenta lo hace una persona, a mano.
// Revisado el 17 dic 2026 con lo montado en la rama (subastas y recorrido en Revisión, desgloses en Datos, ensayo y
// laboratorio en Planificación, cohortes, Embudo y Formularios en Leads). En `manual`, «Simulación:» es lo que se ensaya
// en pantalla sin efectos y «Fuera:» lo que hace una persona en Google Ads, en la web o en el CRM.

export type GuideBlock = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M';
/** Estado en el manual: implementado, solo diagnóstico, manual o falta (la herramienta no lo hace). */
export type GuideState = 'implementado' | 'diagnostico' | 'manual' | 'falta';
export type GuideCadence = 'diaria' | 'semanal' | 'nivel' | 'mensual' | 'trimestral' | 'evento' | 'siempre';
/** Pantallas internas a las que puede llevar una técnica (la dirección la arma `links.ts`). */
export type GuideTarget =
  | 'hoy'
  | 'hallazgos'
  | 'resumen'
  | 'revision'
  | 'porque'
  | 'rendimiento'
  | 'datos'
  | 'datos_horas'
  | 'datos_campanas'
  | 'terminos'
  | 'plan_margen'
  | 'plan_dinero'
  | 'plan_cliente'
  | 'plan_resultados'
  | 'plan_ajustes'
  | 'mes'
  | 'acuerdo'
  | 'leads'
  | 'leads_guia'
  | 'leads_embudo'
  | 'leads_formularios'
  | 'aprendizaje';

export type Technique = {
  id: string;
  block: GuideBlock;
  name: string;
  state: GuideState;
  /** Riesgo del manual (R0-R3, RC o combinaciones como «R1/R2»). */
  risk: string;
  cadence: GuideCadence;
  /** Capacidades de Planificación (`CAP_LABEL` de lib/ads/plan-rules.ts) que dan evidencia en la revisión. */
  caps: readonly string[];
  /** Controles de la auditoría de la cuenta (lib/ads/audit-rules.ts) que la miran. Se ven en Resumen → Revisión. */
  audit: readonly string[];
  /** Pantallas internas donde se mira. */
  go: readonly GuideTarget[];
  /** Pasos concretos, en orden. El último suele ser la acción segura dentro de la herramienta. */
  steps: readonly string[];
  check: string;
  rollback: string;
  /** Lo que la herramienta no ve o no hace (sin API, sin regla o fuera de la cuenta) y cómo se sigue a mano. */
  manual?: string;
};

export const BLOCK_LABEL: Record<GuideBlock, string> = {
  A: 'Medición',
  B: 'Retraso y formularios',
  C: 'Horario',
  D: 'Subasta y cuota',
  E: 'Términos y estructura',
  F: 'Calidad del lead',
  G: 'PMax y automatismos',
  H: 'Dispositivo, zona y página',
  I: 'Anuncios',
  J: 'Puja',
  K: 'Presupuesto',
  L: 'Experimentos',
  M: 'Gobierno de la cuenta'
};

export const STATE_LABEL: Record<GuideState, string> = {
  implementado: 'implementado',
  diagnostico: 'solo diagnóstico',
  manual: 'manual',
  falta: 'falta en la herramienta'
};

export const CADENCE_LABEL: Record<GuideCadence, string> = {
  diaria: 'diaria',
  semanal: 'semanal',
  nivel: 'según nivel',
  mensual: 'mensual',
  trimestral: 'trimestral',
  evento: 'por evento',
  siempre: 'siempre'
};

/** Las técnicas a las que el encargo pide más detalle operativo (pasos y seguimiento sin API). */
export const PRIORITY_IDS = ['T20', 'T25', 'T26', 'T27', 'T33', 'T34', 'T38', 'T41'] as const;

const NO_ROLLBACK = 'No aplica: no cambia nada en la cuenta.';
const RESPOND = 'Responde en el elemento: «Hecho (aplicado a mano)», «Más tarde» o «No aplica» con motivo.';

export const TECHNIQUES: readonly Technique[] = [
  // A · Medición
  {
    id: 'T01', block: 'A', name: 'Limpiar las acciones de conversión principales', state: 'diagnostico', risk: 'R3', cadence: 'nivel',
    caps: [], audit: ['conversiones'], go: ['revision', 'datos'],
    steps: ['Mira el control «conversiones» de la auditoría.', 'Compara la serie diaria por acción durante semanas, no un día.', 'Deja como principal solo el contacto o la venta real; avisa al cliente antes.'],
    check: 'Series en paralelo de la acción vieja y la nueva durante la ventana.', rollback: 'Volver a marcar la acción como principal; el periodo puede necesitar T03.'
  },
  {
    id: 'T02', block: 'A', name: 'Detectar la medición rota (a cero o inflada)', state: 'implementado', risk: 'R0', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy', 'datos'],
    steps: ['Abre el hallazgo «Medición rota» en Hoy y su rama (cero o inflada).', 'Contrasta con los leads del CRM antes de concluir.', 'Pide el arreglo de la etiqueta; no toques pujas mientras tanto.'],
    check: 'Conversiones de nuevo en línea con los leads del CRM.', rollback: NO_ROLLBACK,
    manual: 'Una etiqueta rota dentro del gestor de etiquetas no se ve: se revisa con quien lleve la web.'
  },
  {
    id: 'T03', block: 'A', name: 'Excluir de la puja los días sin medir', state: 'diagnostico', risk: 'R3', cadence: 'evento',
    caps: ['PUJ-08'], audit: [], go: ['plan_margen'],
    steps: ['Lee las fechas del elemento «Exclusión de datos».', 'Aplica la exclusión a mano en Google Ads, solo en las campañas afectadas.', RESPOND],
    check: 'Conversiones tras el arreglo dentro de la predicción (28 días).', rollback: 'Una exclusión no se deshace: se corrige su fecha.'
  },
  {
    id: 'T04', block: 'A', name: 'Prueba de punta a punta y modo de consentimiento', state: 'manual', risk: 'R0/RC', cadence: 'trimestral',
    caps: [], audit: [], go: ['revision', 'leads_guia', 'leads_formularios'],
    steps: [
      'Sigue la guía de Leads para la prueba.',
      'En Resumen → Revisión, abre «Recorrido de la medición» y marca cada etapa probada a mano.',
      'Pide a quien gestione el CRM un contacto de prueba con su identificador.',
      'Revisa banner y modo de consentimiento con el cliente.'
    ],
    check: 'El contacto aparece en Google Ads y en el CRM, y su etapa sale «probada».', rollback: 'El cliente borra el contacto de prueba en su CRM.',
    manual: 'Simulación: el simulador de escenarios del recorrido no lee ni envía nada. Fuera: el contacto de prueba lo crea una persona; la herramienta nunca envía un formulario.'
  },
  {
    id: 'T05', block: 'A', name: 'Sustituir una señal débil como única conversión', state: 'diagnostico', risk: 'R3', cadence: 'nivel',
    caps: [], audit: [], go: ['leads_guia', 'datos'],
    steps: ['Mira el saneamiento de medición en Leads.', 'Crea la señal mejor como secundaria, a mano.', 'Cambia la principal solo tras ver ambas series en paralelo.'],
    check: 'Series en paralelo antes de cambiar la principal.', rollback: 'Devolver la principal a la señal vieja.'
  },
  {
    id: 'T06', block: 'A', name: 'Conservar el identificador de clic hasta el CRM', state: 'implementado', risk: 'R0', cadence: 'evento',
    caps: [], audit: [], go: ['leads_guia', 'leads'],
    steps: ['Copia el fragmento de la guía de Leads.', 'Quien lleve la web lo instala.', 'Vigila la proporción de leads sin identificador.'],
    check: 'Baja la proporción de leads sin identificador.', rollback: 'Quitar el fragmento de la web.',
    manual: 'La instalación en la web la hace una persona.'
  },
  // B · Retraso de conversión y formularios
  {
    id: 'T07', block: 'B', name: 'No juzgar los días que aún no han madurado', state: 'implementado', risk: 'R0', cadence: 'siempre',
    caps: [], audit: [], go: ['porque', 'hallazgos'],
    steps: ['Lee el diagnóstico sin los días inmaduros.', 'No bajes pujas ni presupuesto por los últimos dos o tres días.'],
    check: 'A la semana, el día «malo» se ha rellenado.', rollback: NO_ROLLBACK
  },
  {
    id: 'T08', block: 'B', name: 'Conocer el retraso del dato horario', state: 'implementado', risk: 'R0', cadence: 'siempre',
    caps: [], audit: [], go: ['datos'],
    steps: ['Pide a administración el retraso medido del latido (Ajustes).', 'Si supera el supuesto de 2 horas, no te fíes de «sin impresiones desde».'],
    check: 'El percentil 90 medido frente al supuesto.', rollback: NO_ROLLBACK
  },
  {
    id: 'T09', block: 'B', name: 'Formulario vivo, sin enviar nada', state: 'implementado', risk: 'R0', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo de página o formulario caído.', 'Avisa a quien lleve la web.', 'Si todas las páginas con gasto caen, ve a T45.'],
    check: 'La siguiente comprobación sale bien.', rollback: NO_ROLLBACK
  },
  {
    id: 'T10', block: 'B', name: 'El lead no llega al cliente', state: 'implementado', risk: 'R0', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy', 'leads_formularios'],
    steps: [
      'Abre el hallazgo de entrega de leads.',
      'Sin CRM al día queda «sin comprobar», nunca «bien».',
      'En Leads → cliente → Formularios, mira qué formulario cuenta para qué cuenta y campaña.',
      'Revisa la integración formulario → CRM antes que la campaña.'
    ],
    check: 'Los leads vuelven a llegar al CRM.', rollback: NO_ROLLBACK
  },
  {
    id: 'T11', block: 'B', name: 'Medir el retraso de cualificación del CRM', state: 'diagnostico', risk: 'R0', cadence: 'mensual',
    caps: [], audit: [], go: ['leads_embudo'],
    steps: [
      'En Leads → cliente → Seguimiento, abre «Cohortes del CRM».',
      'Lee cualificados y ventas por mes del lead; los meses inmaduros salen marcados.',
      'En la vista Embudo, mira «Embudo por etapas» si administración lo configuró.',
      'No tomes las últimas semanas como definitivas.'
    ],
    check: 'La cohorte se estabiliza al madurar.', rollback: NO_ROLLBACK,
    manual: 'Necesita leads marcados y el cliente autorizado. Simulación: sin eso, solo el ejemplo con datos inventados. GoHighLevel da la etapa actual, no el historial.'
  },
  // C · Horario
  {
    id: 'T12', block: 'C', name: 'Leer el rendimiento por día y hora', state: 'implementado', risk: 'R0', cadence: 'nivel',
    caps: [], audit: [], go: ['datos_horas'],
    steps: [
      'Abre Datos → Por horas: matriz día × hora.',
      'Agrupa en franjas antes de concluir; celda no vista es «sin datos», no 0.',
      'Debajo, abre el CSV de Google Ads para separar llamadas y formularios por franja.'
    ],
    check: 'La franja se repite en otro periodo.', rollback: NO_ROLLBACK,
    manual: 'El CSV se descarga a mano y se lee en el navegador: no se sube ni se guarda. Simulación: hay filas de ejemplo para ensayar. La matriz no separa dispositivo (T36).'
  },
  {
    id: 'T13', block: 'C', name: 'Madrugada con gasto y sin conversiones', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: ['PUJ-07'], audit: [], go: ['plan_margen', 'datos'],
    steps: ['Lee el elemento «Horario y dispositivo».', 'Si es «Revisar», completa lo que falta antes de proponer.', 'Quita antes el recurso de llamada nocturno que la campaña.', RESPOND],
    check: 'Coste −10 % a 0 % sin perder conversiones en 28 días (valor de partida).', rollback: 'Si las conversiones caen más del 10 % en 28 días, restaurar la programación.'
  },
  {
    id: 'T13 bis', block: 'C', name: 'Franjas de 2 a 6 horas que convierten poco', state: 'diagnostico', risk: 'R0', cadence: 'nivel',
    caps: ['PUJ-07'], audit: [], go: ['plan_margen'],
    steps: ['Lee el «Revisar» de la franja.', 'Valídala en otro periodo y revisa retardo y calidad del lead.', 'Si hace falta, cambia la programación a mano (T15).'],
    check: 'La señal se repite en otro periodo.', rollback: NO_ROLLBACK
  },
  {
    id: 'T14', block: 'C', name: 'Llamadas fuera de horario o que nadie coge', state: 'implementado', risk: 'R1/RC', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo de llamadas.', 'Programa el recurso de llamada al horario de atención.', 'Habla con el cliente si se pierden en horario.'],
    check: 'Bajan las llamadas perdidas.', rollback: 'Restaurar la programación anterior del recurso.'
  },
  {
    id: 'T15', block: 'C', name: 'Programación de anuncios con Smart Bidding', state: 'manual', risk: 'R2', cadence: 'evento',
    caps: ['PUJ-07'], audit: [], go: ['plan_margen'],
    steps: [
      'Apunta la programación actual antes de tocarla.',
      'Excluye solo franjas con evidencia de T13 o por capacidad del cliente.',
      'Ensáyalo en Técnicas y ensayos → «Ensayar un cambio»: enseña antes, después y cómo volver.',
      'Contrasta con la ayuda vigente de Google y cámbialo a mano en Google Ads.'
    ],
    check: 'Conversiones y CPL en 28 días.', rollback: 'Restaurar la programación apuntada.',
    manual: 'Simulación: el ensayo no escribe en Google Ads y solo lo ve quien edita. Fuera: el cambio y la copia de la programación anterior los hace una persona.'
  },
  // D · Subasta y cuota
  {
    id: 'T16', block: 'D', name: 'Cuota perdida por presupuesto, leída con la estrategia', state: 'diagnostico', risk: 'R2/RC', cadence: 'nivel',
    caps: ['CUO-02'], audit: [], go: ['plan_margen'],
    steps: ['Lee el elemento de cuota perdida.', 'En maximizar conversiones sin objetivo, estar limitada es el diseño.', 'Con margen, mueve presupuesto dentro del contrato o argumenta al cliente.'],
    check: 'CPL dentro del máximo tras 2 semanas.', rollback: 'Devolver el presupuesto a su campaña.'
  },
  {
    id: 'T17', block: 'D', name: 'Separar presupuesto, ranking, competencia y mercado', state: 'implementado', risk: 'R2/R3', cadence: 'nivel',
    caps: [], audit: [], go: ['revision'],
    steps: ['Lee la visibilidad en Resumen → Revisión.', 'Descarta cambios propios antes de culpar a la competencia.'],
    check: 'Según la acción elegida.', rollback: 'Según la acción elegida.'
  },
  {
    id: 'T18', block: 'D', name: 'Topes de CPC que impiden entrar y CPC anómalo', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: ['PUJ-10'], audit: [], go: ['plan_margen', 'rendimiento'],
    steps: ['Lee el elemento «CPC anómalo y topes».', 'Mira primero términos e historial de cambios.', 'Si es el tope, súbelo a mano en pasos del 10-20 %.', RESPOND],
    check: 'CPL dentro del máximo en 28 días.', rollback: 'Volver al tope anterior.'
  },
  {
    id: 'T19', block: 'D', name: 'Informe de subastas', state: 'manual', risk: 'R0', cadence: 'evento',
    caps: [], audit: [], go: ['revision'],
    steps: [
      'Descarga el CSV de Estadísticas de subastas en Google Ads.',
      'Ábrelo en Resumen → Revisión → Visibilidad → «Competidores en la subasta».',
      'Las cifras «< 10 %» se quedan así; un CSV es una ventana de fechas, no una serie.',
      'Úsalo al revisar marca (T25) o ante CPC al alza.'
    ],
    check: 'El mismo informe un mes después.', rollback: NO_ROLLBACK,
    manual: 'La API no devuelve el informe: la descarga es manual. El CSV se lee en el navegador y no se guarda; apunta fuera lo que quieras comparar.'
  },
  {
    id: 'T20', block: 'D', name: 'Contar con los cambios de Google antes de culpar al mercado', state: 'diagnostico', risk: 'R0', cadence: 'evento',
    caps: ['PUJ-10'], audit: [], go: ['hallazgos', 'rendimiento'],
    steps: [
      'Abre el diagnóstico del hallazgo y su calendario de cambios de Google.',
      'Comprueba si la subida coincide con un cambio fechado (p. ej. CPA objetivo limitado desde el 17 ago 2026).',
      'Revisa el historial de cambios propios de la cuenta en esas fechas.',
      'Si coincide, no toques pujas: apunta la causa y vuelve a mirar en 2 semanas.'
    ],
    check: 'El CPC se estabiliza sin cambio propio en 2-4 semanas.', rollback: NO_ROLLBACK,
    manual: 'El calendario es una lista curada en el código: un cambio de Google reciente puede no estar. Contrasta con los avisos oficiales.'
  },
  // E · Términos, palabras y estructura
  {
    id: 'T21', block: 'E', name: 'Lote semanal de términos con protecciones', state: 'implementado', risk: 'R1/R2', cadence: 'semanal',
    caps: [], audit: [], go: ['terminos'],
    steps: ['Abre el lote en Términos.', 'Aprueba grupos y copia, o «Preparar» y «Confirmar» si administración encendió escrituras.'],
    check: 'Cierre automático al verse la negativa en el historial.', rollback: 'Quitar la negativa de la lista o de la campaña.'
  },
  {
    id: 'T22', block: 'E', name: 'Un término nuevo se come el gasto del día', state: 'implementado', risk: 'R1/R2', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy', 'terminos'],
    steps: ['Abre el hallazgo del término.', 'Decide hoy: negativa o palabra clave propia.'],
    check: 'El gasto del término cae al día siguiente.', rollback: 'Quitar la negativa o la palabra.'
  },
  {
    id: 'T23', block: 'E', name: 'Negativas que bloquean lo que convierte', state: 'implementado', risk: 'R2', cadence: 'semanal',
    caps: [], audit: ['negativas_bloquean'], go: ['revision', 'terminos'],
    steps: ['Mira el control «negativas que bloquean».', 'Quita o estrecha la negativa a mano.'],
    check: 'El término vuelve a convertir.', rollback: 'Volver a añadir la negativa.',
    manual: 'Las variantes cercanas que añade Google no se ven.'
  },
  {
    id: 'T24', block: 'E', name: 'Búsquedas de lugares fuera de la zona', state: 'implementado', risk: 'R1/R2', cadence: 'semanal',
    caps: [], audit: ['lugares_fuera_zona'], go: ['revision', 'terminos'],
    steps: ['Mira el control de lugares fuera de zona.', 'Confirma la zona de la ficha si tiene más de 6 meses.', 'Añade negativas de lugar a mano.'],
    check: 'Baja el gasto en lugares fuera de zona.', rollback: 'Quitar las negativas de lugar.'
  },
  {
    id: 'T25', block: 'E', name: 'Marca separada y con puja sencilla', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: ['PUJ-11', 'CUO-06'], audit: ['marca_generico'], go: ['revision', 'plan_margen', 'plan_cliente'],
    steps: [
      'Mira el control «marca y genérico» de la auditoría.',
      'Lee «Marca con Smart Bidding» y «Regla única de marca» en Técnicas y ensayos.',
      'Mira el informe de subastas de la campaña de marca (T19).',
      'Si hay que separar, hazlo a mano: cuota objetivo y tope de CPC bajo.',
      'Informa la marca aparte como gasto defensivo.'
    ],
    check: 'Leads de marca y totales del CRM en 28 días.', rollback: 'Si los leads de marca caen más del 15 % en 28 días, volver a la estrategia anterior.',
    manual: 'Competidores en marca solo se ven en el informe de subastas (T19): ábrelo en Visibilidad y apunta quién y desde cuándo.'
  },
  {
    id: 'T26', block: 'E', name: 'Estructura ni demasiado partida ni demasiado junta', state: 'diagnostico', risk: 'R3', cadence: 'trimestral',
    caps: ['EST-03'], audit: [], go: ['plan_margen', 'plan_resultados', 'plan_ajustes', 'acuerdo'],
    steps: [
      'Lee «Demasiado partida o demasiado junta».',
      'Si una campaña está separada a propósito, guarda el motivo en Ajustes y datos.',
      'En Resultados → «Rentabilidad por servicio», apunta ticket, margen y cierre de cada servicio.',
      '«Analizar sin guardar» dice si una campaña mezcla servicios de valor muy distinto.',
      'Consulta antes de juntar o separar: cambia lo que aprende la puja.'
    ],
    check: 'CPL y volumen dos ciclos después.', rollback: 'Volver a la estructura anterior, apuntada antes del cambio.',
    manual: 'En la revisión, la mezcla de servicios sigue «sin comprobar». Las cifras por servicio las da el cliente y no se verifican. Fuera: juntar o separar se hace a mano en Google Ads.'
  },
  {
    id: 'T27', block: 'E', name: 'Gasto que Google esconde y términos en tendencia', state: 'diagnostico', risk: 'R1/R2', cadence: 'nivel',
    caps: ['TER-09', 'TER-10'], audit: [], go: ['plan_dinero', 'terminos', 'plan_ajustes'],
    steps: [
      'Lee «Lo que Google esconde» y «Términos nuevos y en tendencia».',
      'Si salen apagadas, la cuenta no tiene volumen: se encienden en Ajustes y datos.',
      'Con gasto invisible alto, revisa concordancias y negativas, no adivines términos.',
      'Los términos en tendencia buenos van al lote semanal (T21).'
    ],
    check: 'Baja la parte del gasto sin término visible.', rollback: 'Volver a la concordancia anterior.',
    manual: 'Google no muestra todos los términos: lo oculto solo se cuantifica, no se lista.'
  },
  // F · Calidad del lead y CRM
  {
    id: 'T28', block: 'F', name: 'Lista semanal de contactos buenos', state: 'implementado', risk: 'R0', cadence: 'semanal',
    caps: [], audit: [], go: ['leads'],
    steps: ['Marca los leads en Leads.', 'Envía el borrador al cliente por su canal habitual, a mano.'],
    check: 'El cliente responde qué leads eran buenos.', rollback: NO_ROLLBACK,
    manual: 'La lista no sale sola: enviarla sería un mensaje a un cliente real.'
  },
  {
    id: 'T29', block: 'F', name: 'Calidad por campaña, franja y zona', state: 'implementado', risk: 'R0', cadence: 'semanal',
    caps: [], audit: [], go: ['leads'],
    steps: ['Mira la calidad por campaña, franja y zona en Leads.', 'Úsala para horario (T13), zona (T37) y campañas.'],
    check: 'Con pocos marcados la señal es débil.', rollback: NO_ROLLBACK
  },
  {
    id: 'T30', block: 'F', name: 'Subir lead cualificado y venta a Google', state: 'implementado', risk: 'R3', cadence: 'evento',
    caps: [], audit: [], go: ['leads'],
    steps: ['Comprueba consulta legal, autorización y sector no sensible.', 'Solo super_admin lo enciende; viene apagado.'],
    check: 'Conciliación fila a fila.', rollback: 'No hay retirada: se corrige el valor.',
    manual: 'Ninguna subida real está acreditada aquí.'
  },
  {
    id: 'T31', block: 'F', name: 'Leads totales del negocio como árbitro', state: 'implementado', risk: 'R0', cadence: 'mensual',
    caps: [], audit: [], go: ['mes', 'leads'],
    steps: ['Compara conversiones de Google con leads totales del CRM.', 'Si Google sube y el total no, sospecha canibalización (T33, T25).'],
    check: 'Leads totales del mes frente al anterior.', rollback: NO_ROLLBACK,
    manual: 'El CRM no trae llamadas ni WhatsApp: pide la cifra al cliente y pégala en «Cohortes del CRM» (se valida y no se guarda).'
  },
  {
    id: 'T32', block: 'F', name: 'Tasa de cierre vigilada', state: 'implementado', risk: 'RC', cadence: 'trimestral',
    caps: [], audit: [], go: ['leads_embudo', 'plan_cliente'],
    steps: [
      'Mira la tasa de cierre del trimestre en Seguimiento.',
      'Contrasta en Embudo → «Oportunidades del CRM» con su tasa de cierre.',
      'Si cae sin cambio de términos, háblalo con el cliente.'
    ],
    check: 'Tasa del trimestre siguiente.', rollback: NO_ROLLBACK,
    manual: 'Las oportunidades se leen sin guardar: ejemplo inventado, CSV anonimizado o GoHighLevel en solo lectura con aceptación en pantalla.'
  },
  // G · Performance Max y automatismos
  {
    id: 'T33', block: 'G', name: 'Redes de PMax y canibalización con Búsqueda', state: 'diagnostico', risk: 'R3', cadence: 'nivel',
    caps: ['GOO-02'], audit: ['pmax_redes'], go: ['revision', 'plan_margen', 'mes'],
    steps: [
      'Mira el control «redes de PMax»: con más del 90 % «mixto» no hay reparto.',
      'Lee «Canibalización PMax/AI Max ↔ Búsqueda» en Técnicas y ensayos.',
      'Compara con los leads totales del CRM (T31).',
      'Una PMax heredada que funciona se audita, no se desmonta: consulta antes.'
    ],
    check: 'Leads totales y CPL de Búsqueda tras 2 ciclos.', rollback: 'Volver a la configuración de PMax apuntada antes.',
    manual: 'El reparto por red de PMax es parcial: complétalo con el informe de canal en Google Ads.'
  },
  {
    id: 'T34', block: 'G', name: 'AI Max, textos automáticos y autoaplicadas', state: 'diagnostico', risk: 'R2/R3', cadence: 'mensual',
    caps: [], audit: ['ai_max', 'textos_automaticos', 'autoaplicadas', 'recomendaciones', 'caduca_feb_2027'], go: ['revision'],
    steps: [
      'Mira los controles de AI Max, textos automáticos, autoaplicadas y recomendaciones.',
      'Apaga en Google Ads las autoaplicadas que tocan gasto.',
      'AI Max solo como experimento (T49 o T50), nunca por defecto.',
      'Apunta qué quedó encendido y por qué.'
    ],
    check: 'El mes siguiente, ninguna autoaplicada de gasto aplicada.', rollback: 'Volver a encender la opción, apuntada antes.',
    manual: 'Apagar autoaplicadas se hace en Google Ads → Recomendaciones; la herramienta solo lo detecta.'
  },
  {
    id: 'T35', block: 'G', name: 'Socios de búsqueda y Display dentro de Búsqueda', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: ['GOO-05'], audit: ['socios_busqueda', 'display_en_busqueda'], go: ['revision', 'plan_margen'],
    steps: ['Mira los controles de socios y Display.', 'Decide por coste por lead cualificado, no por CTR.'],
    check: 'CPL de la red en 28 días.', rollback: 'Volver a activar la red.'
  },
  // H · Dispositivo, zona y página
  {
    id: 'T36', block: 'H', name: 'Dispositivo con lead caro', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: ['PUJ-07'], audit: [], go: ['plan_margen', 'datos_campanas', 'porque'],
    steps: [
      'Lee la parte de dispositivo de «Horario y dispositivo».',
      'Contrasta en Datos → Por campaña → «Por dispositivo», con su filtro de red y cobertura.',
      'La tabla describe y no propone ajuste: prefiere un objetivo de CPA distinto antes que el −100 %.',
      RESPOND
    ],
    check: 'Conversiones del dispositivo en 28 días.', rollback: 'Si las conversiones caen más del 15 % en 28 días, quitar el ajuste.'
  },
  {
    id: 'T37', block: 'H', name: 'Presencia frente a interés y zona real', state: 'diagnostico', risk: 'R2', cadence: 'nivel',
    caps: [], audit: ['presencia_interes', 'zona_real'], go: ['revision'],
    steps: ['Mira los controles de presencia y zona real.', 'En negocio local, presencia física salvo motivo apuntado.'],
    check: 'Baja el coste fuera de zona.', rollback: 'Volver a la opción anterior.'
  },
  {
    id: 'T38', block: 'H', name: 'Página con gasto y sin resultado, velocidad y sintonía', state: 'diagnostico', risk: 'R0/RC', cadence: 'nivel',
    caps: ['LAN-05', 'LAN-03', 'LAN-02', 'LAN-01'], audit: [], go: ['plan_dinero', 'plan_margen', 'hoy'],
    steps: [
      'Lee «Landing con gasto y sin resultado» y «Velocidad de las páginas con gasto».',
      'Mira la sintonía término → anuncio → página; si está apagada, es por volumen.',
      'El nivel de calidad es diagnóstico, no objetivo.',
      'Prepara la petición a quien lleve la web y mide antes y después.'
    ],
    check: 'Conversiones de la página 28 días antes y después del cambio.', rollback: 'Lo decide quien lleve la web.',
    manual: 'Cambiar la web es del cliente: la herramienta no publica en ella.'
  },
  {
    id: 'T39', block: 'H', name: 'Embudo después del clic y clics sin sesión', state: 'diagnostico', risk: 'R0', cadence: 'nivel',
    caps: ['PRO-10', 'LAN-07'], audit: [], go: ['plan_margen'],
    steps: [
      'Lee «Embudo después del clic» en Técnicas y ensayos → Margen.',
      'Por página, compara clics de Ads, sesiones de pago, form_start y form_submit.',
      'Lee «Clics sin sesión»: ante picos, revisa tráfico inválido en Google Ads.'
    ],
    check: 'Clics y sesiones de pago vuelven a cuadrar.', rollback: NO_ROLLBACK,
    manual: 'Necesita la propiedad de Analytics en la ficha del cliente; si no, «sin comprobar». Aún no probado con una propiedad real. Un formulario incrustado de un tercero puede no lanzar los eventos.'
  },
  // I · Anuncios
  {
    id: 'T40', block: 'I', name: 'Anuncio rechazado con gasto', state: 'implementado', risk: 'R1', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo del anuncio rechazado.', 'Corrige o recurre hoy, a mano.'],
    check: 'El anuncio vuelve a aprobado.', rollback: 'Restaurar el texto anterior.'
  },
  {
    id: 'T41', block: 'I', name: 'Cobertura mínima, recursos flojos y cumplimiento', state: 'diagnostico', risk: 'R1', cadence: 'nivel',
    caps: ['ANU-01', 'ANU-02', 'ANU-04', 'ANU-06', 'ANU-07', 'ANU-05'], audit: ['recurso_llamada', 'enlaces_sitio'], go: ['plan_dinero', 'revision', 'plan_ajustes'],
    steps: [
      'Lee los elementos de anuncios en «Dinero y anuncios».',
      'Mira los controles de recurso de llamada y enlaces de sitio rotos.',
      'Si falta un anuncio, pide un borrador en Ajustes y datos: lo revisa una persona.',
      'En sector regulado, contrasta el texto con su normativa antes de publicarlo a mano.'
    ],
    check: 'CTR y conversiones del grupo en 28 días.', rollback: 'Restaurar el anuncio o recurso anterior.',
    manual: 'La fuerza del anuncio no es objetivo. Publicar el anuncio se hace a mano en Google Ads.'
  },
  {
    id: 'T42', block: 'I', name: 'Tests de anuncios sin autoengaño', state: 'manual', risk: 'R1', cadence: 'evento',
    caps: [], audit: [], go: ['plan_resultados'],
    steps: [
      'Con poco volumen, no testes.',
      'Con volumen, regístralo en Resultados → «Experimentos manuales» con horizonte y métrica.',
      'Para un A/B limpio, usa un experimento de campaña (T49 o T50).',
      'Cierra al llegar al horizonte, no al primer 95 % mirado a diario.'
    ],
    check: 'Conversiones por impresión al cerrar el horizonte.', rollback: 'Volver al anuncio de control.',
    manual: 'Simulación: el registro admite datos inventados para ensayar el veredicto. Fuera: crear o pausar anuncios se hace a mano en Google Ads.'
  },
  // J · Puja
  {
    id: 'T43', block: 'J', name: 'Estrategia acorde al volumen y objetivo realista', state: 'diagnostico', risk: 'R3', cadence: 'semanal',
    caps: ['PUJ-02', 'PUJ-04'], audit: [], go: ['plan_margen', 'acuerdo'],
    steps: ['Lee «Estrategia coherente con el volumen» y «Objetivo irreal».', 'El objetivo es el CPL del Acuerdo.', 'Consulta antes de cambiar la estrategia.'],
    check: 'CPL y volumen tras 2 ciclos.', rollback: 'Volver al objetivo anterior, apuntado antes.'
  },
  {
    id: 'T44', block: 'J', name: 'Manos quietas tras un cambio', state: 'implementado', risk: 'R0', cadence: 'nivel',
    caps: ['PUJ-06'], audit: [], go: ['plan_margen'],
    steps: ['Respeta la fecha de «manos quietas».', 'Cambios de ±20 % como mucho, uno cada 10-14 días.'],
    check: 'Evaluar tras 2 ciclos o 2 semanas.', rollback: NO_ROLLBACK
  },
  // K · Presupuesto
  {
    id: 'T45', block: 'K', name: 'Página caída con gasto: proponer pausa', state: 'implementado', risk: 'R2', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo de página caída.', '«Pausar campaña…» solo si administración encendió escrituras, con confirmación.'],
    check: 'La página vuelve y la campaña se reanuda.', rollback: 'Reanudar la campaña.'
  },
  {
    id: 'T46', block: 'K', name: 'Ritmo de gasto, campaña parada o desbocada', state: 'implementado', risk: 'R1/R2', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo de ritmo.', 'Comprueba el historial antes de corregir.'],
    check: 'El gasto vuelve al ritmo pactado.', rollback: 'Volver al presupuesto anterior.'
  },
  {
    id: 'T47', block: 'K', name: 'Escenarios, reducción honesta y escalado con semáforo', state: 'diagnostico', risk: 'RC', cadence: 'mensual',
    caps: ['PLAN-02', 'PLAN-03', 'ESC-03', 'ESC-04', 'NEG-02', 'PUJ-05'], audit: [], go: ['plan_margen', 'plan_cliente', 'mes'],
    steps: ['Mira el semáforo y los escenarios.', 'Compara el lead de más con el CPL máximo.', 'Con la agenda llena, nunca subir.'],
    check: 'Medir dos semanas tras cada tramo del 10-20 %.', rollback: 'Volver al presupuesto anterior.'
  },
  // L · Experimentos y aprendizaje
  {
    id: 'T48', block: 'L', name: 'Prueba por semanas alternas', state: 'manual', risk: 'R2', cadence: 'trimestral',
    caps: ['CUO-06'], audit: [], go: ['plan_resultados', 'plan_margen', 'leads'],
    steps: [
      'Elige qué alternar (marca, socios, remarketing).',
      'Regístralo en Resultados → «Experimentos manuales» con calendario de semanas alternas.',
      'Enciende y apaga en Google Ads por semanas completas, 4-8 semanas.',
      'Apunta cada semana leads totales del CRM, orgánico y llamadas de la ficha.'
    ],
    check: 'Veredicto del registro; con menos de unos 10 leads por semana, «no concluyente».', rollback: 'Dejar la opción como estaba.',
    manual: 'Simulación: el veredicto se puede ensayar con datos inventados. Fuera: encender y apagar cada semana lo hace una persona en Google Ads.'
  },
  {
    id: 'T49', block: 'L', name: 'Experimento dentro de la cuenta', state: 'implementado', risk: 'R0/R1', cadence: 'evento',
    caps: [], audit: [], go: ['plan_resultados'],
    steps: ['«Probar en la mitad» en un elemento de riesgo bajo con 4 o más campañas.', 'Aplica a mano en las tratadas.'],
    check: 'El cierre compara tratadas y control.', rollback: 'Deshacer en las tratadas.'
  },
  {
    id: 'T50', block: 'L', name: 'Experimentos de campaña de Google', state: 'manual', risk: 'R2/R3', cadence: 'evento',
    caps: [], audit: [], go: ['plan_resultados'],
    steps: [
      'Solo con volumen.',
      'Registra el diseño en Resultados → «Experimentos manuales» con métrica y horizonte.',
      'Crea el experimento a mano en Google Ads.',
      'Al cerrar, apunta sus resultados en el registro.'
    ],
    check: 'Resultado del experimento al cerrar.', rollback: 'Terminar el experimento sin aplicarlo.',
    manual: 'Simulación: el cuerpo para la API es solo vista previa y nunca se envía. Fuera: se crea y se sigue en Google Ads; la herramienta no lee sus cifras.'
  },
  {
    id: 'T51', block: 'L', name: 'Evaluar lo aplicado contra su predicción', state: 'implementado', risk: 'R0', cadence: 'mensual',
    caps: [], audit: [], go: ['plan_resultados', 'aprendizaje'],
    steps: ['Mira «Lo aplicado y su resultado».', 'Lleva lo aprendido a Aprendizaje.'],
    check: 'Veredicto al cerrar la ventana.', rollback: NO_ROLLBACK
  },
  // M · Gobierno de la cuenta
  {
    id: 'T52', block: 'M', name: 'Cambios ajenos en algo con gasto', state: 'implementado', risk: 'R0', cadence: 'diaria',
    caps: [], audit: [], go: ['hoy'],
    steps: ['Abre el hallazgo de cambios ajenos.', 'Pregunta al autor antes de deshacer.'],
    check: 'El cambio queda explicado.', rollback: 'Lo decide quien hizo el cambio.',
    manual: 'Los cambios hechos con Editor están por comprobar con una cuenta real.'
  },
  {
    id: 'T53', block: 'M', name: 'Acuerdo de objetivos por cliente', state: 'implementado', risk: 'RC', cadence: 'evento',
    caps: [], audit: [], go: ['acuerdo'],
    steps: ['Rellena CPL máximo y presupuesto en Acuerdo.', 'Sin acuerdo, muchas reglas de dinero quedan «sin comprobar».'],
    check: 'Las reglas de dinero dejan de salir «sin comprobar».', rollback: 'Volver a la versión anterior del acuerdo.'
  }
];
