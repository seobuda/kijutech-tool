// Planes didácticos por pasos para simulación. No ejecuta cambios ni presupone soporte de API.
export type Step = { action: string; verify: string; rollback: string | null };

const PLANS: Record<number, Step[]> = {
  4: [
    { action: 'Confirmar con el cliente el horario real de atención telefónica',
      verify: 'Horario confirmado en la ficha del piloto', rollback: null },
    { action: 'Ajustar el horario del recurso de llamada a ese horario',
      verify: 'Recursos > Llamada muestra el horario nuevo y estado Apto', rollback: 'Restaurar el horario anterior anotado' },
    { action: 'Revisar llamadas perdidas fuera de horario tras 7 días',
      verify: 'Informe de llamadas sin llamadas nuevas fuera de horario', rollback: null },
  ],
  23: [
    { action: 'Crear la campaña de marca en PAUSA con presupuesto propuesto',
      verify: 'Campaña en estado Pausada y presupuesto anotado', rollback: 'Eliminar la campaña creada' },
    { action: 'Revisar y aprobar el presupuesto antes de activar la campaña',
      verify: 'Presupuesto aprobado y sin superar la inversión acordada', rollback: 'Mantener la campaña en pausa' },
    { action: 'Activar tras la aprobación y excluir la marca en genéricas solo al verificar cobertura',
      verify: 'Impresiones de marca en la nueva campaña y no en genéricas', rollback: 'Retirar la negativa en genéricas y comprobar cobertura antes de pausar la campaña de marca' },
  ],
  31: [
    { action: 'Comprobar que la campaña de búsqueda de marca está activa y sirve',
      verify: 'Campaña de marca con impresiones en los últimos 7 días', rollback: null },
    { action: 'Vincular la lista de exclusión de marca a la campaña PMax',
      verify: 'Ajustes de PMax muestran la lista vinculada', rollback: 'Desvincular la lista de marca' },
    { action: 'Revisar a los 14 días el tráfico de marca en ambas campañas',
      verify: 'Búsquedas de marca atribuidas a la campaña de marca', rollback: null },
  ],
  32: [
    { action: 'Anotar qué recomendaciones automáticas están activas',
      verify: 'Captura o lista guardada en la ficha del piloto', rollback: null },
    { action: 'Confirmar con el cliente si quiere conservar alguna',
      verify: 'Respuesta del cliente registrada', rollback: null },
    { action: 'Desactivar las no autorizadas',
      verify: 'Aplicación automática sin opciones no autorizadas', rollback: 'Reactivar las opciones anotadas' },
  ],
  44: [
    { action: 'Validar que la conversión principal es fiable y sin duplicados',
      verify: 'Conversiones cuadran con el CRM en ±10% durante 30 días', rollback: null },
    { action: 'Cambiar la estrategia con un objetivo prudente aprobado',
      verify: 'Ajustes muestran la estrategia nueva y estado Aprendiendo', rollback: 'Volver a la estrategia anterior anotada' },
    { action: 'No tocar pujas ni presupuesto durante 14 días y revisar',
      verify: 'Historial de cambios sin cambios en ese periodo', rollback: null },
  ],
  58: [
    { action: 'Comprobar que la landing nueva carga por HTTPS y registra conversiones',
      verify: 'Envío de prueba visible como conversión en la acción correcta', rollback: null },
    { action: 'Crear experimento 50/50 entre la landing actual y la nueva',
      verify: 'Experimento con reparto 50/50 y ambas URLs aptas', rollback: 'Finalizar el experimento sin aplicar' },
    { action: 'Decidir solo con muestra suficiente en ambas ramas',
      verify: 'Al menos 10 conversiones cualificadas por rama', rollback: null },
  ],
  59: [
    { action: 'Reunir evidencia: comparar conversiones con envíos reales del CRM',
      verify: 'Diferencia documentada y etiqueta duplicada identificada', rollback: null },
    { action: 'Eliminar el doble disparo y usar «Una» solo si se cuenta un lead por clic',
      verify: 'Una sola fuente activa; recuento Una en un lead, Todas en una compra', rollback: 'Restaurar la configuración anotada' },
    { action: 'Valorar con dirección una exclusión solo si la puja usa datos erróneos',
      verify: 'Exclusión de datos con fechas correctas', rollback: null },
  ],
  65: [
    { action: 'Confirmar consentimiento y tasas de cualificación por campaña en el CRM',
      verify: 'Informe del CRM con tasas y consentimiento registrado', rollback: null },
    { action: 'Proponer valores por calidad y obtener aprobación del cliente',
      verify: 'Valores aprobados por escrito en la ficha', rollback: null },
    { action: 'Revisar el objetivo de lead cualificado y el origen de sus valores antes de usarlo en pujas',
      verify: 'Objetivo activo en la campaña y valores correctos en cada etapa', rollback: 'Restaurar los objetivos anteriores anotados' },
  ],
};

export function checklist(id: number): Step[] {
  const plan = Number.isInteger(id) ? PLANS[id] : undefined;
  if (!plan) throw new Error(`Sin plan para el id ${id}`);
  return plan.map(s => ({ ...s }));
}
