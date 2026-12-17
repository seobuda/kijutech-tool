// Solo agregados de una cuenta. Sin URL, gclid, correo, teléfonos ni identificadores de contactos.
import { z } from 'zod';
function isYmd(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day;
}

const n = z.number().int().min(0).max(10_000_000);
const yes = z.boolean();
const cohort = z.object({ leads: n, qualified: n, spendCents: n }).strict();
const signal = z.discriminatedUnion('type', [
  z.object({ type: z.literal('auction'), owner: z.enum(['client','former_agency','unknown']), otherAccount: yes, matchedAds: n, overlappingDays: n }).strict(),
  z.object({ type: z.literal('google_form'), submissions: n, downloaded: n, delivered: n, oldestPendingHours: n, deliveryChecked: yes }).strict(),
  z.object({ type: z.literal('redirect'), probes: n, arrivedWithId: n, passedBefore: yes, consentGranted: yes, newRedirect: yes }).strict(),
  z.object({ type: z.literal('quality'), change: z.enum(['broad','ai_max','none']), before: cohort, after: cohort, mature: yes, comparable: yes }).strict(),
  z.object({ type: z.literal('form_change'), changed: yes, received: n, matchedAds: n, counted: n, lagElapsed: yes }).strict(),
  z.object({ type: z.literal('tag'), deployment: yes, distinctSubmissions: n, repeatedSameAction: n, counted: n, deduplicated: yes }).strict(),
  z.object({ type: z.literal('spam'), reviewed: n, confirmedSpam: n, baselineReviewed: n, baselineSpam: n }).strict()
]);
export type Evidence = z.infer<typeof signal>;
export const evidenceSchema = signal.superRefine((s, ctx) => {
  const valid = s.type === 'quality' ? [s.before,s.after].every(x => x.qualified <= x.leads)
    : s.type === 'spam' ? s.confirmedSpam <= s.reviewed && s.baselineSpam <= s.baselineReviewed
    : s.type === 'form_change' ? s.matchedAds <= s.received
    : s.type === 'redirect' ? s.arrivedWithId <= s.probes
    : s.type === 'google_form' ? Math.max(s.delivered,s.downloaded) <= s.submissions
    : s.type === 'tag' ? s.repeatedSameAction <= s.distinctSubmissions : true;
  if (!valid) ctx.addIssue({code:'custom', message:'Recuentos incompatibles'});
});
const packet = z.object({
  accountId: z.string().uuid(), simulated: yes, day: z.string().refine(isYmd), evidence: evidenceSchema
}).strict();

export function readPacket(raw: string, accountId: string, simulated: boolean, today: string) {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const parsed = packet.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const d = parsed.data;
    return d.accountId === accountId && d.simulated === simulated && d.day <= today && Date.parse(today) - Date.parse(d.day) <= 6 * 86400000 ? d : null;
  } catch { return null; }
}

export type EvidenceHit = { title: string; detail: string; next: string; confidence: 'media' | 'posible' };
export function checkEvidence(s: Evidence): EvidenceHit | null {
  const hit = (title: string, detail: string, next: string, confidence: EvidenceHit['confidence'] = 'media') =>
    ({title, detail, next, confidence});
  switch (s.type) {
    case 'auction':
      if (s.owner !== 'unknown' && s.otherAccount && s.matchedAds >= 2 && s.overlappingDays >= 2)
        return hit('Posible competencia entre cuentas', 'Hay anuncios de ' + (s.owner === 'client' ? 'otra cuenta del cliente' : 'la agencia anterior') + ' durante ' + s.overlappingDays + ' días coincidentes.', 'Comprueba dominios, zonas y horarios con el titular antes de cambiar pujas.', 'posible');
      break;
    case 'google_form':
      if (s.deliveryChecked && s.submissions > 0 && !s.delivered && !s.downloaded && s.oldestPendingHours >= 24)
        return hit('Formularios de Google sin recoger', s.submissions + ' envíos sin descarga ni entrega al CRM.', 'Recupera los envíos y revisa la entrega automática con el responsable.');
      break;
    case 'redirect':
      if (s.newRedirect && s.consentGranted && s.passedBefore && s.probes >= 2 && !s.arrivedWithId)
        return hit('La redirección pierde el identificador de clic', 'Se perdió en las ' + s.probes + ' pruebas con consentimiento. Antes se conservaba.', 'Comprueba los parámetros en cada salto y repite la prueba.');
      break;
    case 'quality': {
      const b = s.before, a = s.after;
      if (s.mature && s.comparable && s.change !== 'none' && Math.min(b.leads,a.leads) >= 30 && b.qualified >= 10 &&
          a.spendCents > 0 && a.spendCents / a.leads < b.spendCents / b.leads && a.qualified / a.leads <= 0.6 * b.qualified / b.leads &&
          a.qualified * b.spendCents < b.qualified * a.spendCents)
        return hit('Leads más baratos y menos cualificados', 'Tras activar ' + (s.change === 'broad' ? 'concordancia amplia' : 'AI Max') + ' pasaron de ' + b.qualified + '/' + b.leads + ' a ' + a.qualified + '/' + a.leads + ' cualificados. Empeoró el coste por cualificado.', 'Compara términos y etapas del mismo embudo antes de atribuir el cambio.', 'posible');
      break;
    }
    case 'form_change':
      if (s.changed && s.lagElapsed && s.matchedAds >= 5 && s.counted === 0)
        return hit('El formulario nuevo recibe leads sin medirlos', 'El CRM recibió ' + s.matchedAds + ' envíos de Ads y Google registró cero tras el plazo de atribución.', 'Prueba el disparador del formulario nuevo y revisa el consentimiento.');
      break;
    case 'tag':
      if (s.deployment && !s.deduplicated && s.distinctSubmissions >= 2 && s.repeatedSameAction >= 2 && s.counted >= s.distinctSubmissions + s.repeatedSameAction)
        return hit('Posible doble conteo de conversiones', 'La misma acción se repitió en ' + s.repeatedSameAction + ' envíos distintos tras publicar etiquetas.', 'Contrasta Tag Assistant con los eventos y comprueba la deduplicación.');
      break;
    case 'spam':
      if (Math.min(s.reviewed,s.baselineReviewed) >= 20 && s.confirmedSpam >= 10 &&
          s.confirmedSpam / s.reviewed >= Math.max(0.25, 2 * s.baselineSpam / s.baselineReviewed))
        return hit('Aumento de spam confirmado', s.confirmedSpam + ' de ' + s.reviewed + ' revisados son spam frente a ' + s.baselineSpam + ' de ' + s.baselineReviewed + '.', 'Revisa procedencia y protección del formulario. Separa el spam de los leads sin venta.');
  }
  return null;
}
