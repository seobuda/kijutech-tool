import 'server-only';
import { adsClientLimits } from '@/lib/ads/client-limits';
import { adsReportMessageBlocker } from '@/lib/ads/report-message-guard';
import { registerClientLimitsProvider, registerClientMessageGuard } from '@/lib/core/capabilities';

// Módulo Google Ads: alta en el núcleo al arrancar (lo llama wireApp() en la web y en el trabajador).
//  - Tipos de trabajo de la cola (ads.descubrir, ads.estructura, ads.sincronizar, ads.cambios, ads.latido, ads.historico)
//    y sus procesos periódicos (scopeType «cuenta»; scopeId = id de ads_accounts, «» para la MCC).
//  - Tarea del planificador «google ads»: una vez por hora da de alta o apaga los procesos según las cuentas seguidas, y a
//    las 06:30 de Madrid encola la descarga de métricas de todas (job_schedules deriva la hora; el parte de la mañana del
//    paso 2 depende de esta).
//  - Comprobación de Salud del sistema (MED-00).
// Todo es lectura de Google Ads.
import { registerHealthCheck, registerReportSection, registerRetention, registerScheduled, registerSmokeRoutes } from '@/lib/core/capabilities';
import { recordStep } from '@/lib/ads/account-refresh';
import type { RefreshStep } from '@/lib/ads/refresh-steps';
import { enqueueJob, registerJobKind, registerProcess } from '@/lib/core/jobs';
import type { QuotaOpts } from '@/lib/ads/client';

// E8 (Fable, tanda 3): lo que pide una persona con «Descargar ahora» (`manual` en el trabajo) gasta de la clase diaria y no
// de la reserva de vigilancia; la descarga programada sigue con su clase de siempre.
const manualQuota = (p: Record<string, unknown>): QuotaOpts | undefined => (p.manual === true ? { cls: 'diaria' } : undefined);
import { adsHealth } from '@/lib/ads/health';
import { ADS_ALERTS_TASK, runAdsAlerts } from '@/lib/ads/alerts';
import { ADS_TASKS_TASK, registerAdsTaskButtons, runAdsTasks } from '@/lib/ads/avisos-tasks';
import { registerAdsApprovalSource, registerAdsNegativesSource } from '@/lib/ads/approval-source';
import { evaluateAccount, evaluateAgency, evaluateSourceHealth } from '@/lib/ads/findings';
import { checkLandings } from '@/lib/ads/landing';
import { syncSignals } from '@/lib/ads/signals';
import { runAudit } from '@/lib/ads/audit';
import { closeByHistory, syncTerms } from '@/lib/ads/terms';
import { registerAdsTermEvals } from '@/lib/ads/term-evals';
// 30 nov 2026: la tarea de la pausa de emergencia ya no escribe: solo propone (el planificador no importa nada que escriba).
import { proposeEmergencyPauses } from '@/lib/ads/pause-proposals';
import { reportError } from '@/lib/core/errors';
import { registerLeadCapabilities } from '@/lib/ads/lead-jobs';
import { learningPass, runPlanning } from '@/lib/ads/plan';
import { registerAdsPlanEvals } from '@/lib/ads/plan-evals';
import { registerAdsExpertEvals } from '@/lib/ads/expert-evals';
import { adsSmokeRoutes } from '@/lib/ads/smoke';
import { EXPERT_KEEP_DAYS, purgeExpertQuestions } from '@/lib/ads/expert';
import { registerAdsAgentTools } from '@/lib/ads/plan-tool';
import { runDiagnosis } from '@/lib/ads/diagnostics';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { getAccount, getSettingsRow, getSyncState, POLICY_KEEP_DAYS, purgePolicyDays } from '@/lib/ads/store';
import { DELIVERY_KEEP_DAYS, purgeDeliveries } from '@/lib/ads/avisos-store';
import { adsPurgeOn } from '@/lib/ads/dia-cero';
import { addDays, structureIsFresh, zonedParts } from '@/lib/ads/rules';
import { ADS_CALIBRATION_TASK, CALIBRATION_JOB, runCalibration, weeklyCalibration } from '@/lib/ads/replay';
// Paso 7 (revisión, cierre de mes, previsión e informe al cliente).
import { runRevisionDaily, weeklyReportLines } from '@/lib/ads/revision';
import { ACCOUNT_PROCESSES, ADS_JOB, backfillDetail, discoverAccounts, enqueueAccountSyncs, syncChanges, syncClose, syncHistoryChunk, syncHourly, syncMetrics, syncRepaso, syncSchedules, syncStatus, syncStructure } from '@/lib/ads/sync';
import { enqueueCloseAndStatus } from '@/lib/ads/cierre';
// Lote 3A «Cupo y descarga»: sonda como trabajo propio, pasadas de métricas por reloj y ventana tras el reinicio del cupo.
import { runProbeNow } from '@/lib/ads/compat';
import { dueMetricSlot, firstRunInQuotaWindow, QUOTA_WINDOW } from '@/lib/ads/quota';
import { stableOffsetMinutes } from '@/lib/core/jobs';
import { runBackfill } from '@/lib/ads/backfill';

const accountOf = (payload: Record<string, unknown>) => String(payload.accountId ?? '');
const summary = (r: unknown) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : { r });

export const ADS_SCHEDULED_TASK = 'google ads';

const G = globalThis as unknown as { __kijuAdsHour?: Map<string, number>; __kijuAdsWired?: boolean; __kijuAdsPause?: Map<string, number>; __kijuAdsTasks?: Map<string, number>; __kijuAdsClose?: Map<string, number> };
/** Tarea del planificador de la pausa de emergencia (paquete C, decisión 10a). */
export const ADS_PAUSE_TASK = 'ads pausa de emergencia';

let done = false;
export function registerAdsCapabilities(): void {
  // Antes del retorno temprano: volver a registrar la misma clave es inocuo y refresca la guarda del registro global.
  registerClientMessageGuard('ads.month', adsReportMessageBlocker);
  if (done) return;
  done = true;

  registerJobKind({ kind: ADS_JOB.descubrir, timeoutS: 180, maxConcurrent: 1, maxAttempts: 2, run: async (ctx) => summary(await discoverAccounts(ctx.tenantId, { signal: ctx.signal, heartbeat: ctx.heartbeat })) });
  registerJobKind({ kind: ADS_JOB.estructura, timeoutS: 300, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, p) => {
    // La pasada programada no repite las 12 consultas si un cambio en la cuenta ya trajo la estructura hace menos de 6 h.
    if (p.__schedule && structureIsFresh(await getSyncState(ctx.tenantId, accountOf(p), 'estructura'), new Date())) return { skipped: 'la estructura ya se descargó hace menos de 6 h' };
    return summary(await syncStructure(ctx.tenantId, accountOf(p), { signal: ctx.signal, heartbeat: ctx.heartbeat }));
  } });
  // Paso 2: al terminar métricas, latido o páginas, se evalúan las reglas de esa cuenta (también si la descarga falló:
  // así el hallazgo 15 y los «sin comprobar» salen a tiempo). Una sola evaluación abierta por cuenta (dedupeKey).
  const thenEvaluate = async <T,>(tenantId: string, accountId: string, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } finally {
      await enqueueJob({ tenantId, kind: ADS_JOB.evaluar, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority: 5, dedupeKey: `${ADS_JOB.evaluar}:${accountId}` }).catch(() => undefined);
    }
  };
  registerJobKind({ kind: ADS_JOB.sincronizar, timeoutS: 300, maxConcurrent: 2, maxAttempts: 3, run: async (ctx, p) => {
    const id=accountOf(p), tenantId=ctx.tenantId;
    const opts={signal:ctx.signal,heartbeat:ctx.heartbeat,quota:manualQuota(p)};
    if(p.checkAccount===true){
      const [settings,account]=await Promise.all([getSettingsRow(tenantId),getAccount(tenantId,id)]);
      if(p.manual!==true || !settings?.syncEnabled || !account?.tracked || account.simulated!==p.simulated ||
        account.simulated!==(settings.authMode==='sim'))return {skipped:'Cuenta o conexión modificada.'};
      const progress=async (step:RefreshStep)=>{
        ctx.signal.throwIfAborted();
        await recordStep(tenantId,ctx.job.id,step);
      };
      const refresh={...opts,progress,quota:p.entry===true?{cls:'fondo' as const}:opts.quota};
      await progress('changes');
      const changes=await syncChanges(tenantId,id,{...refresh,noFollowUp:true});
      if('skipped' in changes)return summary(changes);
      await closeByHistory(tenantId,id).catch(()=>0);
      await progress('campaigns');
      const structure=await syncStructure(tenantId,id,refresh);
      if('skipped' in structure)return summary(structure);
      await progress('metrics');
      const metrics=await syncMetrics(tenantId,id,refresh);
      if('skipped' in metrics)return summary(metrics);
      await progress('keywords');
      const terms=await syncTerms(tenantId,id,{signal:ctx.signal,readOnlyRefresh:true,quota:refresh.quota});
      const incomplete:RefreshStep[]=[];
      if('partial' in metrics&&metrics.partial)incomplete.push('segments');
      if('skipped' in terms||typeof terms.keywords!=='number'||typeof terms.pmax!=='number')incomplete.push('keywords');
      await progress('today');
      const hourly=await syncHourly(tenantId,id,{...refresh,force:true});
      if('skipped' in hourly)incomplete.push('today');
      await progress('review');
      const checked=await evaluateAccount(tenantId,id,{mode:'todas'});
      if('skipped' in checked)return summary(checked);
      return {checkedAccount:true, rules:checked.evaluated.length,incomplete,termsTo:'to' in terms?terms.to:null};
    }
    // Cierre de ayer (24 dic 2026): las mismas métricas y sus 24 horas.
    const cierre=typeof p.cierre==='string'?p.cierre:null;
    return summary(await thenEvaluate(tenantId,id,async ()=>summary(cierre?await syncClose(tenantId,id,cierre,{...opts,...(p.repesca==='todo'||p.repesca==='horas'?{repesca:p.repesca}:{})}):await syncMetrics(tenantId,id,opts))));
  }});
  // Estado cada 3 horas; al terminar se evalúa: un rechazo con gasto o una cuenta suspendida interrumpen como siempre.
  registerJobKind({ kind: ADS_JOB.estado, timeoutS: 120, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, p) => summary(await thenEvaluate(ctx.tenantId, accountOf(p), () => syncStatus(ctx.tenantId, accountOf(p), { signal: ctx.signal, heartbeat: ctx.heartbeat }))) });
  // Paso 4: tras el historial de cambios, las negativas del lote que ya aparecen en él quedan «aplicadas» (sin red).
  registerJobKind({
    kind: ADS_JOB.cambios,
    timeoutS: 300,
    maxConcurrent: 2,
    maxAttempts: 3,
    run: async (ctx, p) => {
      const r = summary(await syncChanges(ctx.tenantId, accountOf(p), { signal: ctx.signal, heartbeat: ctx.heartbeat, quota: manualQuota(p) }));
      const applied = await closeByHistory(ctx.tenantId, accountOf(p)).catch(() => 0);
      return { ...r, negativasAplicadas: applied };
    }
  });
  // Bloque 3 (3 dic): los 90 días de grupos, palabras y anuncios bajo petición (botón de Rendimiento). De uno en uno, un intento.
  registerJobKind({ kind: ADS_JOB.detalle90, timeoutS: 300, maxConcurrent: 1, maxAttempts: 1, run: async (ctx, p) => summary(await backfillDetail(ctx.tenantId, accountOf(p), { signal: ctx.signal })) });
  // En la pasada del alta (`alta`) solo descarga: el primer lote sale en su ventana, ya con la línea base de la cuenta.
  // Paso 4: lote de términos. Un solo intento y de uno en uno: un reintento no debe duplicar el lote.
  registerJobKind({ kind: ADS_JOB.terminos, timeoutS: 600, maxConcurrent: 1, maxAttempts: 1, run: async (ctx, p) => summary(await syncTerms(ctx.tenantId, accountOf(p), { signal: ctx.signal, forceBatch: p.forceBatch === true, readOnlyRefresh: Boolean(p.alta) })) });
  // Paso 5: llamadas y formularios de Google, una vez al día; después se evalúan las reglas de esa cuenta.
  registerJobKind({ kind: ADS_JOB.senales, timeoutS: 300, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, p) => summary(await thenEvaluate(ctx.tenantId, accountOf(p), () => syncSignals(ctx.tenantId, accountOf(p), { signal: ctx.signal }))) });
  // Paso 10 y final: planificación (datos, nivel de calidad diario, revisión según el nivel) y, una vez al día por cuenta
  // de la herramienta, el aprendizaje (evaluar lo aplicado y cerrar experimentos). Un intento: «Rehacer» no se duplica.
  registerJobKind({
    kind: ADS_JOB.planificar,
    timeoutS: 600,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx, p) => {
      const r = summary(await runPlanning(ctx.tenantId, accountOf(p), { fresh: p.fresh === true, userId: typeof p.userId === 'number' ? p.userId : null, signal: ctx.signal }));
      const day = zonedParts(new Date(), 'Europe/Madrid').date;
      const settings = await getSettingsRow(ctx.tenantId);
      if ((settings?.state as { lastLearningPass?: string } | undefined)?.lastLearningPass !== day) {
        // Se marca al terminar: si falla, el siguiente trabajo del día lo reintenta.
        const aprendizaje = await learningPass(ctx.tenantId);
        await patchSettingsState(ctx.tenantId, { lastLearningPass: day });
        return { ...r, aprendizaje };
      }
      return r;
    }
  });
  registerJobKind({ kind: ADS_JOB.latido, timeoutS: 120, maxConcurrent: 3, maxAttempts: 2, run: async (ctx, p) => summary(await thenEvaluate(ctx.tenantId, accountOf(p), () => syncHourly(ctx.tenantId, accountOf(p), { signal: ctx.signal, heartbeat: ctx.heartbeat, quota: manualQuota(p) }))) });
  registerJobKind({ kind: ADS_JOB.landing, timeoutS: 300, maxConcurrent: 2, maxAttempts: 1, run: async (ctx, p) => summary(await thenEvaluate(ctx.tenantId, accountOf(p), () => checkLandings(ctx.tenantId, accountOf(p)))) });
  // Paso 3: auditoría de higiene (la primera vez crea la de entrada; después, vigilancia diaria). `fresh` = «Repetir». Un solo intento y de uno en uno: un reintento de «Repetir» no debe crear otra auditoría.
  registerJobKind({ kind: ADS_JOB.auditar, timeoutS: 300, maxConcurrent: 1, maxAttempts: 1, run: async (ctx, p) => {
    // Cuenta recién añadida: la auditoría de entrada fija la línea base, así que espera a la estructura, las métricas y el primer
    // tramo del histórico (dos repeticiones a la media hora; después queda para su ventana de siempre).
    const intento = Number(p.alta) || 0;
    if (intento > 0) {
      const [e, m, h] = await Promise.all((['estructura', 'metricas', 'historico'] as const).map((s) => getSyncState(ctx.tenantId, accountOf(p), s)));
      if (!e?.lastOkAt || !m?.lastOkAt || !(Number((h?.cursor as { chunks?: number } | undefined)?.chunks) > 0)) {
        if (intento < 3) await enqueueJob({ tenantId: ctx.tenantId, kind: ADS_JOB.auditar, payload: { accountId: accountOf(p), alta: intento + 1 }, scopeType: 'cuenta', scopeId: accountOf(p), priority: 5, runAt: new Date(Date.now() + 30 * 60_000), dedupeKey: `${ADS_JOB.auditar}:${accountOf(p)}:alta:${intento + 1}` });
        return { skipped: 'esperando la primera descarga y el primer tramo del histórico' };
      }
    }
    return summary(await runAudit(ctx.tenantId, accountOf(p), { fresh: p.fresh === true, userId: typeof p.userId === 'number' ? p.userId : null, signal: ctx.signal }));
  } });
  registerJobKind({ kind: ADS_JOB.evaluar, timeoutS: 180, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, p) => summary(await evaluateAccount(ctx.tenantId, accountOf(p), { mode: p.mode === 'todas' ? 'todas' : 'auto' })) });
  // Histórico: tramos de 90 días mientras quede tiempo; si no termina, se encola la continuación.
  registerJobKind({
    kind: ADS_JOB.historico,
    timeoutS: 600,
    maxConcurrent: 1,
    maxAttempts: 3,
    run: async (ctx, p) => {
      const accountId = accountOf(p);
      const started = Date.now();
      let last: Record<string, unknown> = {};
      while (Date.now() - started < 240_000 && !ctx.signal.aborted) {
        last = summary(await syncHistoryChunk(ctx.tenantId, accountId, { signal: ctx.signal, heartbeat: ctx.heartbeat }));
        await ctx.heartbeat();
        if (last.done || last.skipped) break;
      }
      // Paso 3: con el histórico completo, la auditoría de entrada ya tiene su línea base de 90 días. Lote 3A (R2): en la
      // ventana que sigue al reinicio del cupo, no en cuanto acaba el histórico (que puede ser de madrugada).
      const runAt = firstRunInQuotaWindow(new Date(), stableOffsetMinutes(`${ADS_JOB.auditar}:${accountId}`, QUOTA_WINDOW.lengthMinutes));
      if (last.done) await enqueueJob({ tenantId: ctx.tenantId, kind: ADS_JOB.auditar, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority: 7, runAt, dedupeKey: `${ADS_JOB.auditar}:${accountId}:historico` }).catch(() => undefined);
      if (!last.done && !last.skipped) {
        await enqueueJob({ tenantId: ctx.tenantId, kind: ADS_JOB.historico, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority: 8, dedupeKey: `${ADS_JOB.historico}:${accountId}:${String(last.chunks ?? '')}` });
      }
      return last;
    }
  });

  // --- Lote 3A «Cupo y descarga» (29 nov 2026) ---
  // R5: repaso semanal de conversiones tardías (3-6 operaciones, clase «diaria»); un fallo de cupo se aplaza, no falla.
  registerJobKind({ kind: ADS_JOB.repaso, timeoutS: 300, maxConcurrent: 1, maxAttempts: 2, run: async (ctx, p) => summary(await syncRepaso(ctx.tenantId, accountOf(p), { signal: ctx.signal, heartbeat: ctx.heartbeat })) });
  // N4: sonda de compatibilidad como trabajo propio (antes dentro de «descubrir» y de una petición web). Un intento: el
  // progreso se guarda cada 10 consultas y la siguiente sigue desde ahí.
  registerJobKind({
    kind: ADS_JOB.sonda,
    timeoutS: 600,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx, p) => {
      const r = await runProbeNow(ctx.tenantId, typeof p.accountId === 'string' ? p.accountId : null, typeof p.by === 'string' ? p.by : 'sistema', { signal: ctx.signal, heartbeat: ctx.heartbeat, secondAccountId: typeof p.secondAccountId === 'string' ? p.secondAccountId : null });
      if (!r.ok) return { error: r.error };
      return { queries: r.state.queries, passed: r.state.passed, failed: r.state.failed, complete: r.state.complete };
    }
  });
  // --- fin lote 3A

  // --- Paso 6: diagnóstico con el porqué, en modo sombra (toda la agencia a la vez; sin red salvo la curva semanal) ---
  registerJobKind({ kind: ADS_JOB.diagnostico, timeoutS: 600, maxConcurrent: 1, maxAttempts: 2, run: async (ctx) => summary(await runDiagnosis(ctx.tenantId)) });
  registerProcess({ key: ADS_JOB.diagnostico, scopeType: 'cuenta', label: 'Google Ads: diagnóstico de caídas de leads con su porqué (modo sombra)', defaultEveryMinutes: 120, enqueue: () => ({ kind: ADS_JOB.diagnostico, priority: 7 }) });
  // --- fin paso 6 ---

  registerProcess({ key: ADS_JOB.descubrir, scopeType: 'cuenta', label: 'Google Ads: cuentas de la MCC y vínculo con la ficha', defaultEveryMinutes: 1440, enqueue: () => ({ kind: ADS_JOB.descubrir, priority: 6 }) });
  for (const proc of ACCOUNT_PROCESSES) {
    registerProcess({ key: proc.key, scopeType: 'cuenta', label: proc.label, defaultEveryMinutes: proc.every, enqueue: (_t, scopeId) => ({ kind: proc.key, payload: { accountId: scopeId }, priority: proc.key === ADS_JOB.latido ? 4 : 6 }) });
  }

  registerScheduled(ADS_SCHEDULED_TASK, async (tenantId) => {
    // Una vez por hora y cuenta de la herramienta: procesos al día con las cuentas seguidas (sin red ni coste).
    const hour = Math.floor(Date.now() / 3_600_000);
    const seen = (G.__kijuAdsHour ??= new Map());
    const settings = await getSettingsRow(tenantId);
    if (!settings) return;
    if (seen.get(tenantId) !== hour) {
      seen.set(tenantId, hour);
      await syncSchedules(tenantId);
      // Paso 2: la MCC entera (hallazgo 15 de ámbito agencia), una vez por hora.
      await evaluateAgency(tenantId);
      // B4 (revisión de la tanda 3): y la regla 15 de cada cuenta, sin depender de que se encole una descarga (si los
      // procesos de una cuenta se paran, nadie la evaluaría). Sin red ni cupo. Un fallo no para lo demás.
      await evaluateSourceHealth(tenantId).catch((e) => reportError({ source: 'ads', area: 'fuentes', tenantId, message: 'Google Ads: fallo al comprobar nuestras fuentes', error: e, severity: 'aviso' }));
      // --- Paso 7: una vez al día desde las 07:00 de Madrid (sin red ni IA): cierres de mes (previo desde el día −5, final
      // el día 1), previsiones con su error publicado y borrador del informe al cliente. Un fallo no para la descarga.
      const md = zonedParts(new Date(), 'Europe/Madrid');
      const st = (settings.state ?? {}) as Record<string, unknown>;
      if (md.hour >= 7 && st.lastRevisionRun !== md.date && settings.authMode !== 'none') {
        // Se marca al terminar: si el proceso cae a mitad, la hora siguiente lo reintenta.
        await runRevisionDaily(tenantId)
          .then(() => patchSettingsState(tenantId, { lastRevisionRun: md.date }))
          .catch((e) => console.error('[ads] revisión diaria:', e instanceof Error ? e.message : e));
      }
      // --- fin paso 7
    }
    if (!settings.syncEnabled || settings.authMode === 'none') return;
    // Cierre de ayer y estado cada 3 horas, por cuenta y en su huso. Una vez por minuto; un fallo no para las métricas.
    const minute = Math.floor(Date.now() / 60_000);
    const closes = (G.__kijuAdsClose ??= new Map());
    if (closes.get(tenantId) !== minute) {
      closes.set(tenantId, minute);
      await enqueueCloseAndStatus(tenantId).catch((e) => reportError({ source: 'ads', area: 'cierre', tenantId, message: 'Google Ads: fallo al encolar los cierres del día', error: e, severity: 'error' }));
    }
    // Lote 3A (R1.4): métricas en tres pasadas por reloj de Madrid (06:30, 13:00 y 19:00) en vez de cada 6 h; el latido ya
    // cubre el día en curso. La de las 06:30 lleva también el historial de cambios (el parte de la mañana depende de ella).
    const st = (settings.state ?? {}) as { lastMorningSync?: string; metricSlots?: Record<string, string> };
    const slot = dueMetricSlot(new Date(), { manana: st.lastMorningSync, ...(st.metricSlots ?? {}) });
    if (slot) {
      // La pasada se anota DESPUÉS de encolarla: si encolar falla, se repite en la vuelta siguiente (antes se perdía).
      await enqueueAccountSyncs(tenantId, slot.key === 'manana' ? [ADS_JOB.sincronizar, ADS_JOB.cambios] : [ADS_JOB.sincronizar], `${slot.key}:${slot.date}`);
      if (slot.key === 'manana') await patchSettingsState(tenantId, { lastMorningSync: slot.date });
      else await patchSettingsState(tenantId, { metricSlots: { ...(st.metricSlots ?? {}), [slot.key]: slot.date } });
    }
  });

  // Paso 2: avisos (modo sombra por defecto: sin encender en Ajustes no sale nada). Cada 30 s, solo el líder.
  registerScheduled(ADS_ALERTS_TASK, async (tenantId) => {
    await runAdsAlerts(tenantId);
  });

  // --- Avisos y tareas (29 nov 2026): propuestas de tarea por hallazgo, las automáticas y su caducidad, en una tarea
  // propia (no dentro del bucle de avisos). Cada 30 s el líder; trabaja cada minuto. Botones x:ads:… del dueño.
  registerScheduled(ADS_TASKS_TASK, async (tenantId) => {
    const seen = (G.__kijuAdsTasks ??= new Map());
    const slot = Math.floor(Date.now() / 60_000);
    if (seen.get(tenantId) === slot) return;
    seen.set(tenantId, slot);
    try {
      await runAdsTasks(tenantId);
    } catch (e) {
      reportError({ source: 'ads', area: 'tareas', tenantId, message: 'Google Ads: fallo en las tareas de los avisos', error: e, severity: 'error' });
    }
  });
  registerAdsTaskButtons();
  registerAdsApprovalSource();
  registerAdsNegativesSource();
  // Director de cuenta (M3): los límites acordados del cliente, para Estrategia.
  registerClientLimitsProvider(adsClientLimits);
  // --- fin Avisos y tareas

  // --- Relleno de fondo (24 dic 2026): meses anteriores de búsquedas y palabras, y lo urgente de una cuenta nueva. Una vuelta de
  // 4 minutos para toda la agencia; si queda trabajo, la siguiente la encola `syncSchedules` (cada hora) o, por tiempo, él mismo.
  registerJobKind({
    kind: ADS_JOB.relleno,
    timeoutS: 900,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx) => {
      if (!(await getSettingsRow(ctx.tenantId))?.syncEnabled) return { skipped: 'la descarga está apagada' };
      const r = summary(await runBackfill(ctx.tenantId, { signal: ctx.signal, heartbeat: ctx.heartbeat }));
      if (r.parado === 'tiempo' && Number(r.tramos) > 0)
        await enqueueJob({ tenantId: ctx.tenantId, kind: ADS_JOB.relleno, payload: {}, scopeType: 'cuenta', scopeId: '', priority: 9, runAt: new Date(Date.now() + 5 * 60_000), dedupeKey: `${ADS_JOB.relleno}:${ctx.job.id}` });
      return r;
    }
  });
  // --- fin relleno

  // --- Escritura (paquete C, decisión 10a; desde el 30 nov 2026 SOLO PROPONE): detecta páginas caídas y páginas que vuelven
  // y crea propuestas de pausar o reanudar que una persona confirma en el panel (aviso con enlace, nunca botón). Las pausas
  // activas del código anterior pasan a propuesta de reanudar. Nunca escribe en Google Ads. Cada 30 s el líder; cada 5 min.
  registerScheduled(ADS_PAUSE_TASK, async (tenantId) => {
    const seen = (G.__kijuAdsPause ??= new Map());
    const slot = Math.floor(Date.now() / 300_000);
    if (seen.get(tenantId) === slot) return;
    seen.set(tenantId, slot);
    try {
      await proposeEmergencyPauses(tenantId);
    } catch (e) {
      reportError({ source: 'ads', area: 'escritura', tenantId, message: 'Google Ads: fallo en las propuestas de pausa de emergencia', error: e, severity: 'error' });
    }
  });

  // --- Tanda 3 · lote 3C (calibración, mejora N1): repetición de los últimos 90 días con las reglas de hoy, sin red ni
  // avisos. Trabajo propio (un intento, de uno en uno) que encolan «Repetir 90 días» y, los lunes, la tarea semanal.
  registerJobKind({ kind: CALIBRATION_JOB, timeoutS: 600, maxConcurrent: 1, maxAttempts: 1, run: async (ctx, p) => summary(await runCalibration(ctx.tenantId, { by: typeof p.by === 'string' ? p.by : 'semanal' })) });
  registerScheduled(ADS_CALIBRATION_TASK, async (tenantId) => {
    try {
      await weeklyCalibration(tenantId);
    } catch (e) {
      reportError({ source: 'ads', area: 'calibracion', tenantId, message: 'Google Ads: fallo al encolar la calibración semanal', error: e, severity: 'aviso' });
    }
  });
  // --- fin calibración

  // --- Lote 6C (R11): purga de las dos tablas que crecían sin fin, en la limpieza semanal del núcleo. Ventanas propias
  // (no las del panel): políticas por grupo y día a 180 días; entregas de avisos a 400 (nunca las «pendientes»).
  // Lote final: APAGADAS por defecto (borran filas: línea roja hasta el OK de Enric). Cada pasada relee el interruptor
  // `ads_settings.state.purgeEnabled` (lo enciende un admin en Ajustes → Día de la cuenta real); apagado, no borran nada.
  registerRetention('ads: políticas por grupo y día (180 días)', async (tenantId) => ((await adsPurgeOn(tenantId)) ? purgePolicyDays(tenantId, addDays(zonedParts(new Date(), 'Europe/Madrid').date, -POLICY_KEEP_DAYS)) : 0));
  registerRetention('ads: entregas de avisos (400 días)', async (tenantId) => ((await adsPurgeOn(tenantId)) ? purgeDeliveries(tenantId, new Date(Date.now() - DELIVERY_KEEP_DAYS * 86_400_000)) : 0));
  // E9b (2 dic): las preguntas a «Pregunta a la IA», a 180 días (mismo interruptor de purgas).
  registerRetention('ads: preguntas al experto (180 días)', async (tenantId) => ((await adsPurgeOn(tenantId)) ? purgeExpertQuestions(tenantId, new Date(Date.now() - EXPERT_KEEP_DAYS * 86_400_000)) : 0));
  // --- fin lote 6C

  registerHealthCheck('ads', adsHealth);
  // Paso 7: resumen de la semana de Google Ads en el informe semanal de Operaciones (INF-02; nunca con datos simulados).
  registerReportSection('ads', { title: '📣 Google Ads', order: 24, weekly: (t) => weeklyReportLines(t) });
  // Paso 4: examen del prompt del juez de términos (IA → Prompts).
  registerAdsTermEvals();

  // --- Paso leads (paquete D, 29 nov 2026): sumidero de leads, oyente de respuestas y trabajo «ads.leads» -----------
  registerLeadCapabilities();
  // Paso 10: examen del redactor de anuncios (IA → Prompts) y herramienta de solo lectura para los agentes (INF-06).
  registerAdsPlanEvals();
  registerAdsExpertEvals();
  // 3 dic: la ficha de una cuenta en las pruebas de pantallas tras el despliegue (cuenta simulada vacía de la cuenta de pruebas).
  registerSmokeRoutes('ads: ficha de una cuenta', adsSmokeRoutes);
  registerAdsAgentTools();
}
