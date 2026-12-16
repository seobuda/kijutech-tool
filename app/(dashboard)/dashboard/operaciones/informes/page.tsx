import Link from 'next/link';
import { requirePagePermission } from '@/lib/auth/permissions';
import { Button } from '@/components/ui/button';
import { getPrivateBrief, getPrivateBriefConfig } from '@/lib/operaciones/private-brief';
import { PrivateBriefView } from './private-brief-view';
import { PrivateBriefSettings } from './private-brief-settings';
import { listClients } from '@/lib/operaciones/clients';
import { getMonthWork, monthRange } from '@/lib/operaciones/client-activity';
import { htmlToPlain } from '@/lib/operaciones/telegram';
import { shiftDate, todayIn } from '@/lib/operaciones/jornada';
import { buildMorningBrief, buildWeeklyReport, mondayOf, weekRange, REPORT_TZ } from '@/lib/operaciones/reports';
import { MonthDrafts, MorningPreview, WeeklyView, type Draft } from './informes-view';

export const dynamic = 'force-dynamic';

const VIEWS = [
  { key: 'semana', label: 'Informe semanal' },
  { key: 'parte', label: 'Parte de hoy' },
  { key: 'mes', label: 'Trabajo del mes' }
] as const;

// Operaciones → Informes (revisión de autonomía): el detalle de lo que llega por Telegram. Se calcula al abrir, de
// los datos guardados. Solo administración.
export default async function InformesPage({ searchParams }: { searchParams: Promise<{ vista?: string; semana?: string; mes?: string; cierres?: string }> }) {
  const user = await requirePagePermission('admin');
  const sp = await searchParams;
  const view = VIEWS.find((v) => v.key === sp.vista)?.key ?? 'semana';
  const thisMonday = mondayOf(todayIn(REPORT_TZ));

  let body: React.ReactNode;
  if (view === 'semana') {
    const valid = sp.semana && /^\d{4}-\d{2}-\d{2}$/.test(sp.semana) && sp.semana <= thisMonday ? mondayOf(sp.semana) : shiftDate(thisMonday, -7);
    const weeks = Array.from({ length: 8 }, (_, i) => shiftDate(thisMonday, -7 * i)).map((m) => ({ monday: m, label: i18nWeek(m, thisMonday) }));
    const report = await buildWeeklyReport(user.tenantId, valid);
    body = <WeeklyView report={report} weeks={weeks} />;
  } else if (view === 'parte') {
    // Un fallo de lectura se distingue de «no hay parte» o «sin configurar». El detalle solo va a los logs.
    const [b, briefResult, configResult] = await Promise.all([
      buildMorningBrief(user.tenantId),
      getPrivateBrief(user.tenantId).then(
        (value) => ({ ok: true as const, value }),
        () => {
          console.error('[informes] No se pudo cargar el parte privado de cierres');
          return { ok: false as const };
        }
      ),
      getPrivateBriefConfig(user.tenantId).then(
        (value) => ({ ok: true as const, value }),
        () => {
          console.error('[informes] No se pudo cargar la configuración del parte de cierres');
          return { ok: false as const };
        }
      ),
    ]);
    const privateBrief = briefResult.ok ? briefResult.value : null;
    const briefConfig = configResult.ok ? configResult.value : null;
    const loadError = !configResult.ok
      ? 'No se pudo cargar la configuración de cierres.'
      : !briefResult.ok
        ? 'No se pudo cargar el parte de cierres.'
        : null;
    body = <>
      {sp.cierres === 'guardado' && <p role="status" className="text-sm text-muted-foreground">Configuración guardada.</p>}
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border p-4">
          <p className="text-sm text-destructive">{loadError}</p>
          <Button asChild size="sm" variant="outline">
            <Link href="?vista=parte">Reintentar</Link>
          </Button>
        </div>
      )}
      {privateBrief && <PrivateBriefView brief={privateBrief} />}
      {briefResult.ok && briefConfig?.enabled && !privateBrief && <p className="text-sm text-muted-foreground">Aún no hay un parte de cierres disponible.</p>}
      {briefConfig && <PrivateBriefSettings config={briefConfig} result={sp.cierres} />}
      <MorningPreview text={htmlToPlain(b.text)} notable={b.notable} />
    </>;
  } else {
    const offset: 0 | -1 = sp.mes === 'actual' ? 0 : -1;
    const clients = (await listClients(user.tenantId)).filter((c) => c.active && c.clickupOptionId);
    const drafts: Draft[] = [];
    let error: string | null = null;
    try {
      for (const c of clients) {
        const w = await getMonthWork(user.tenantId, c, offset);
        if (!w.items.length) continue;
        const fmt = (ms: number) => new Intl.DateTimeFormat('es-ES', { timeZone: REPORT_TZ, day: '2-digit', month: '2-digit' }).format(new Date(ms));
        drafts.push({
          client: c.name,
          count: w.items.length,
          text: `Trabajo realizado para ${c.name} en ${w.label}:\n\n${w.items.map((i) => `• ${i.title} (${fmt(i.doneMs)})`).join('\n')}\n\nUn saludo,\nEquipo Kijutech`
        });
      }
    } catch (e) {
      console.error('[informes] trabajo del mes:', e instanceof Error ? e.message : e);
      error = 'No se pudo leer ClickUp ahora mismo. Vuelve a intentarlo en un minuto.';
    }
    body = <MonthDrafts drafts={drafts} label={monthRange(offset).label} offset={offset} error={error} withoutField={(await listClients(user.tenantId)).filter((c) => c.active && !c.clickupOptionId).length} />;
  }

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold">Informes</h2>
        <p className="mt-0.5 text-sm text-muted-foreground text-pretty">
          Lo que te llega por Telegram, con el detalle. El parte de la mañana sale de lunes a viernes solo si hay algo que contar; el semanal, los
          lunes; el aviso del trabajo del mes, el primer día laborable. Horas y opciones en Sistema → Automatizaciones → Informes.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Informe">
        {VIEWS.map((v) => (
          <Button key={v.key} asChild size="sm" variant={v.key === view ? 'default' : 'outline'} role="tab" aria-selected={v.key === view}>
            <Link href={`?vista=${v.key}`}>{v.label}</Link>
          </Button>
        ))}
      </div>
      {body}
    </div>
  );
}

function i18nWeek(monday: string, thisMonday: string): string {
  const w = weekRange(monday);
  if (monday === thisMonday) return `Esta semana (${w.label})`;
  if (monday === shiftDate(thisMonday, -7)) return `La semana pasada (${w.label})`;
  return w.label;
}
