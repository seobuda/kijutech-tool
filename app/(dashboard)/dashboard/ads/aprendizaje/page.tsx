import { GraduationCap } from 'lucide-react';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Fold } from '@/app/(dashboard)/dashboard/ads/fold';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { agencyView } from '@/lib/ads/plan-views';
import { usefulnessView } from '@/lib/ads/usefulness';
import { Aplicado, Experimentos, Memoria, Rentabilidad, Sectores, UsoIA } from './bloques';
import { UsefulnessView } from './usefulness-view';
import { expertUsage } from '@/lib/ads/expert';

export const dynamic = 'force-dynamic';

// Google Ads · Aprendizaje de la agencia (paso final; investigación 5.3, 6.2 y 8). Memoria de resultados medidos por tipo
// de acción (con caducidad de 12 meses, nunca conclusiones en prosa), lo aplicado y su resultado, experimentos, y la
// referencia del sector (solo búsqueda de no marca y solo celdas con 3 o más cuentas; uso interno, decisión 22). AGE-01
// (cuota frente a horas) solo para administradores.
// ADS-17-RESTO: sin botones de cabecera que repiten las pestañas del módulo (AP-10); lo que pide decisión (propuestas de
// umbral) arriba; los históricos («Lo aplicado», «Experimentos») plegados con su recuento a la vista.
export default async function AdsLearningPage() {
  const user = await requirePagePermission('view');
  const isAdmin = (await checkPermission('admin')).ok;
  // Revisor: si la tasa de útiles falla, el resto de Aprendizaje se enseña igual.
  const [v, useful, expert] = await Promise.all([
    agencyView(user.tenantId, isAdmin),
    usefulnessView(user.tenantId).catch((e) => {
      console.error('[ads] tasa de avisos útiles:', e instanceof Error ? e.message : e);
      return null;
    }),
    // E9d: si falla, el resto de Aprendizaje se enseña igual.
    expertUsage(user.tenantId).catch((e) => {
      console.error('[ads] uso de «Pregunta a la IA»:', e instanceof Error ? e.message : e);
      return null;
    })
  ]);
  const measured = v.outcomes.filter((o) => o.verdict);
  const worked = measured.filter((o) => o.verdict === 'funciono').length;
  const harmed = measured.filter((o) => o.verdict === 'perjudico').length;
  const waiting = v.outcomes.length - measured.length;
  const runningExperiments = v.experiments.filter((e) => !e.verdict).length;
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={GraduationCap}
        title="Aprendizaje de Google Ads"
        description="Qué ha funcionado de verdad en la agencia (medido contra su predicción), los experimentos y la referencia de cada sector. Uso interno."
      />
      {v.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cifras de cuentas inventadas (y de dos «pares» simulados por sector para que la referencia tenga 3 cuentas).
        </div>
      )}

      <Section
        title="Avisos útiles"
        description="Qué parte de cada aviso sirvió de verdad, según lo que respondió la gente. Si un aviso es ruidoso, se propone un umbral más callado; lo aprueba una persona de administración, nunca cambia solo."
      >
        {useful ? <UsefulnessView view={useful} isAdmin={isAdmin} /> : <p className="text-sm text-destructive">No se pudo calcular la tasa de avisos útiles ahora mismo (detalle en el registro). Recarga en un momento.</p>}
      </Section>

      <Section title="Memoria de resultados por tipo de acción" description="Solo resultados medidos de los últimos 12 meses. Con estos volúmenes, «no concluyente» será lo más frecuente, y se dice. Nunca deja de proponer algo por esto: solo lo enseña junto a la propuesta.">
        <Memoria v={v} />
      </Section>

      <Section title="Referencia del sector" description="Medianas por cuenta de búsqueda sin marca (90 días) y punto de partida bayesiano de la tasa de conversión. Solo celdas con 3 o más cuentas: con una o dos no hay benchmark.">
        <Sectores v={v} />
      </Section>

      <Fold
        id="aplicado"
        block
        title="Lo aplicado y su resultado"
        summary={
          v.outcomes.length
            ? `${v.outcomes.length} aplicadas · ${worked} funcionaron · ${harmed} perjudicaron · ${waiting} por medir`
            : 'Nada aplicado con predicción todavía.'
        }
      >
        <Aplicado v={v} />
      </Fold>

      <Fold
        id="experimentos"
        block
        title="Experimentos"
        summary={v.experiments.length ? `${v.experiments.length} en total · ${runningExperiments} en curso` : 'Ninguno todavía.'}
      >
        <Experimentos v={v} />
      </Fold>

      <Section
        title="«Pregunta a la IA»: qué se pregunta y qué no sabe responder"
        description="Este mes. Lo que no supo responder (últimos 30 días) dice qué vista o qué palabras faltan en el catálogo. Las cifras de las respuestas las calcula siempre el código."
      >
        <UsoIA expert={expert} />
      </Section>

      {v.profitability && (
        <Section title="Horas y rentabilidad por cuenta (solo administradores)" description="Cuota del contrato frente a las horas del mes de los encargos del cliente. La línea base se mide antes de sacar conclusiones.">
          <Rentabilidad filas={v.profitability} />
        </Section>
      )}
    </PageContainer>
  );
}
