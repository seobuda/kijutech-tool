const ALLOWED = new Set([1, 2, 3, 6, 7, 8, 9, 10, 11, 13, 14, 15, 19, 20, 21, 24, 25, 26, 27, 28, 29, 30, 40, 41, 45, 47, 57]);
const GUIDED = new Set([4, 23, 31, 32, 44, 58, 59, 65]);
const CID = /^(?!0{10})\d{10}$/, NID = /^[1-9]\d{0,18}$/;
const BLOCKS: [number[], string][] = [
  [[5], 'Horario de atención: requiere confirmación del cliente'],
  [[12], 'Negativas geográficas compartidas: afectan fuera de la copia'],
  [[16, 17, 18], 'Listas de negativas compartidas: afectan fuera de la copia'],
  [[22], 'Consolidar duplicadas: requiere revisión entre grupos'],
  [[33, 34, 35, 36, 37, 38, 39], 'Presupuestos: compromiso económico fuera de la prueba'],
  [[42, 43], 'CPA objetivo: depende de puja automatizada y datos reales'],
  [[46, 48, 49, 50, 51, 52, 53], 'Anuncios y recursos: requieren revisión editorial y de políticas'],
  [[54, 55, 56], 'Pausar o reanudar: cambia el estado de servicio real'],
  [[60, 61, 62, 63, 64], 'Medición y CRM: afecta a toda la cuenta'],
];

export type TrialScope = {
  allowedCustomer: string; customer: string; sourceCustomer: string; checkedAt: number;
  campaigns: Array<{ id: string; status: string }>; targetId: string; isolatedIds: string[];
};

export function trialBlock(id: number): string | null {
  if (!Number.isInteger(id) || id < 1 || id > 65) return 'Operación desconocida';
  if (ALLOWED.has(id)) return null;
  if (GUIDED.has(id)) return 'Operación guiada: requiere checklist humana';
  return BLOCKS.find(([ids]) => ids.includes(id))?.[1] ?? 'Operación no admitida en prueba';
}

export function trialPreflight(id: number, scope: TrialScope, now: number): string | null {
  try {
    const block = trialBlock(id);
    if (block) return block;
    if (!scope || typeof scope !== 'object') return 'Ámbito inválido';
    const { allowedCustomer: a, customer: c, sourceCustomer: s, checkedAt, campaigns, targetId, isolatedIds } = scope;
    if (![a, c, s].every(v => typeof v === 'string' && CID.test(v))) return 'ID de cliente inválido';
    if (c !== a) return 'Cuenta incorrecta';
    if (s !== c) return 'Origen equivocado';
    if (!Number.isFinite(now) || !Number.isFinite(checkedAt)) return 'Marca de tiempo inválida';
    if (checkedAt > now) return 'Comprobación con fecha futura';
    if (now - checkedAt > 60_000) return 'Datos con más de 60 segundos';
    if (!Array.isArray(campaigns) || campaigns.length === 0) return 'Sin campañas comprobadas';
    if (!Array.isArray(isolatedIds) || isolatedIds.length === 0) return 'Sin copias aisladas';
    const ids = Array.from(campaigns).map(x => (x && typeof x === 'object' ? x.id : undefined));
    if (!ids.every(v => typeof v === 'string' && NID.test(v)) || !Array.from(isolatedIds).every(v => typeof v === 'string' && NID.test(v))) return 'ID de campaña inválido';
    if (new Set(ids).size !== ids.length || new Set(isolatedIds).size !== isolatedIds.length) return 'IDs de campaña duplicados';
    if (campaigns.some(x => x.status !== 'PAUSED')) return 'Hay campañas no pausadas';
    if (typeof targetId !== 'string' || !NID.test(targetId)) return 'Campaña objetivo inválida';
    if (!ids.includes(targetId) || !isolatedIds.includes(targetId)) return 'Objetivo fuera de las copias aisladas';
    if (isolatedIds.some(v => !ids.includes(v))) return 'Copia aislada no comprobada';
    return null;
  } catch {
    return 'Ámbito inválido';
  }
}
