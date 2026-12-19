import { attention } from '@/lib/ads/detect-schedule';
import type { ManualRow } from '@/lib/ads/opportunity-feed';
import type { AccountDetail } from '@/lib/ads/views';
import type { AuditView } from '@/lib/ads/audit-views';
import type { DatosView } from '@/lib/ads/datos-views';
import type { AccountSignalsView } from '@/lib/ads/signals';
import { periodBrief } from '@/lib/ads/brief-rules';
import { day, dayRange } from '@/lib/ads/format';
import { withPeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { resumenHref } from '@/lib/ads/vistas';
import { findingChange, auditChange, googleChange } from '@/lib/ads/ppc-context';
import { campaignChanges, REC_STALE_DAYS, recLabel, landingCard, panelWords, quickIdeas, recommendationsCard, type ResumenPanelData } from '@/lib/ads/resumen-panel-rules';

// Solo lecturas ya autorizadas para esta cuenta. Ninguna señal manual concede permiso de escritura.
export function manualSources(d: AccountDetail, p: ResumenPanelData | null, datos: DatosView | null,
  audit: AuditView | null, signals: AccountSignalsView | null, pq: PeriodQuery): ManualRow[] {
  const account = d.account.id;
  const root = '/dashboard/ads/cuentas/' + account;
  const review = (hash: string) => resumenHref(account, 'revision', hash);
  const perf = (query: string) => withPeriod(root + '/rendimiento?' + query, pq);
  const rows = new Map<string, ManualRow>();
  const add = (row: ManualRow) => rows.set(row.id, row);
  // Cuando falta la fecha o hay cambios posteriores, se conserva solo el acceso a la fuente.
  const current = (at: string) => {
    if (!p || p.accountId !== account || d.simulatedMode || d.account.simulated) return false;
    const time=Date.parse(at), age=Date.parse(p.now)-time;
    return age>=0 && age<=REC_STALE_DAYS*86400000 && d.changes.every(c=>Date.parse(c.at)<=time);
  };
  const open = d.findings.filter(f => f.status === 'abierto' && f.accountId === account);
  const calls=signals?.calls;
  const age=Date.parse(p?.now??'')-Date.parse(calls?.syncedAt??'');
  const gaps=calls?.ok&&age>=0&&age<=7*86400000?attention(calls.bands??[]):'';
  const reported = (kind: string) => d.findings.some(f => f.accountId === account &&
    (f.status === 'abierto' || f.status === 'silenciado') && f.kind === kind);
  for (const f of open) {
    const change=current(f.lastSeenAt)?findingChange(f):null;
    add({id:'finding:'+f.id, context:change??undefined, source:f.kind==='termino_come_gasto'?'Términos':'Vigilancia',
      title:f.title, detail:(f.lines[0] || f.kindLabel)+(f.kind==='llamadas'?gaps:''),ops:f.kind==='llamadas'&&gaps?[5]:undefined, href:'/dashboard/ads/hallazgos/'+f.id,
      action:'Ver hallazgo', period:day(f.lastSeenAt), priority:f.severity==='alta'?0:f.severity==='media'?1:2});
  }
  if (audit) {
    for (const i of audit.items) {
      if (i.response || (i.status !== 'mal' && !i.needsConfirmation)) continue;
      const allowed=current(i.checkedAt)?auditChange(i):null;
      add({id:'audit:'+i.id, context:allowed?.length?{allowed}:undefined, source:'Auditoría', title:i.label,
        detail:(i.needsConfirmation?'Confirma en la ficha. ':i.regressedAt?'Ha reaparecido. ':'')+i.title,
        href:review('dinero'),action:'Ver auditoría',period:day(i.checkedAt),priority:i.needsConfirmation?2:1});
    }
  } else if (p?.accountId === account && p.audit) {
    for (const i of p.audit.top) add({id:'audit:'+i.id, source:'Auditoría', title:i.label,
      detail:i.title, href:review('dinero'),action:'Ver auditoría',period:day(p.audit.date),priority:1});
  }
  if (datos?.accountId === account && datos.totals.m) {
    const m=datos.totals.m;
    const brief=periodBrief({currency:datos.currency,cur:m,prev:datos.prevTotals?.m ?? null,
      target:d.row?.target ?? null,topFinding:null,measurementOk:d.row?.measurement==='rota'?false:d.row?.measurement==='sana'?true:null,
      withheld:datos.totals.daysGap>0 || (datos.prevTotals?.daysGap ?? 0)>0});
    const links = {
      ranking:['Pérdida por ranking',perf('nivel=palabras&revisar=ranking'),'Revisar pujas'],
      presupuesto:['Pérdida por presupuesto',perf('revisar=presupuesto'),'Revisar presupuesto'],
      cpl:['Coste por lead elevado',withPeriod(root+'/porque?m=cpl',pq),'Investigar coste'],
      conversiones:['Gasto sin conversiones',withPeriod(root+'/porque?m=conversiones',pq),'Investigar conversiones'],
      medicion:['Medición de conversiones','#medicion','Ver medición']
    };
    for (const line of brief) {
      if (!line.review || (line.review==='medicion' && reported('medicion_rota'))) continue;
      const [title,href,action]=links[line.review];
      add({id:'brief:'+line.review,source:'Rendimiento',title,href,action,detail:line.text,
        priority:line.review==='medicion'?0:1,period:line.review==='medicion'?undefined:dayRange(datos.period.from,datos.period.to)});
    }
  }
  if (signals?.calls?.ok && signals.calls.missed14>0 && !reported('llamadas')) {
    add({id:'calls',source:'Llamadas',title:'Llamadas sin atender',detail:signals.calls.missed14+' de '+signals.calls.n14+' llamadas perdidas.'+gaps,ops:gaps?[5]:undefined,
      priority:1,period:'14 días',href:review('despues-del-clic'),action:'Revisar llamadas'});
  }
  for(const f of signals?.forms??[]){
    if(f.status!=='sin_formulario'||open.some(x=>x.kind==='landing_caida' && [x.title,...x.lines].some(t=>t.includes(f.url))))continue;
    add({id:'form:'+f.url,source:'Formularios',title:'Comprueba el formulario de destino',
      detail:'No se detectó un formulario en '+f.url+'. Confirma si la página recibe contactos por otro canal.',
      href:review('despues-del-clic'),action:'Revisar página',priority:1,period:day(f.checkedAt)});
  }
  if (signals?.crm?.connected && signals.crm.lastError) {
    add({id:'crm',source:'CRM',title:'Revisar la conexión del CRM',detail:'La sincronización registró un error.',
      priority:0,href:review('despues-del-clic'),action:'Revisar conexión'});
  }
  if (p?.accountId === account) {
    const why=p.why;
    if(why?.hasPrev && !why.gap){
      for(const c of campaignChanges(why.campaigns,{compare:true,currency:p.currency})){
        if(c.convTone!=='bad'||!c.convChange||c.cost<=0) continue;
        add({id:'campaign:'+c.id,source:'Campañas',title:'Menos conversiones en «'+c.name+'»',
          detail:c.convChange.text+' · '+why.periodLabel,priority:1,
          href:withPeriod(root+'/porque?m=conversiones',pq),action:'Investigar caída'});
      }
    }
    const r=p.recommendations;
    if (r?.state==='ok') {
      const card=recommendationsCard(r,p.now);
      for (const g of card.groups) for (const t of g.types) {
        const allowed = current(r.at) && !card.stale
          ? [...new Set(r.types.filter(x=>x.n>0 && recLabel(x.type)===t.label).flatMap(x=>googleChange(x.type)))] : [];
        add({context:allowed.length?{allowed}:undefined,id:'google:'+g.key+':'+t.label,source:'Google Ads',title:t.label,
          detail:(card.stale?'Comprueba si sigue vigente. ':'')+g.title+' · '+g.hint+' ('+t.n+')',
          href:review('dinero'),action:'Ver auditoría',period:day(r.at),priority:2});
      }
    }
    const k=p.keywords;
    for (const i of quickIdeas({keywords:k?.state==='ok'?k.rows:null,quality:p.quality,
      currency:p.currency,since:k?.coverageFrom,within:panelWords(p.period).within})) {
      if (i.key==='convierten' || i.pct<=0) continue;
      const quality=i.key==='calidad_baja';
      add({id:'idea:'+i.key,source:'Palabras clave',title:quality?'Nivel de calidad bajo':'Palabras sin conversiones',
        detail:(i.weak?'Muestra pequeña. ':'')+i.text,href:perf('nivel=palabras&revisar='+(quality?'ranking':'gasto')),
        action:'Revisar palabras',priority:i.weak?2:1,
        period:quality?day(p.quality?.day):k?dayRange(k.from,k.to):undefined});
    }
    if (p.landings) for (const l of landingCard(p.landings,p.now).problems) {
      if (open.some(f=>f.kind==='landing_caida' && [f.title,...f.lines].some(t=>t.includes(l.url)))) continue;
      add({id:'landing:'+l.url,source:'Páginas de destino',title:l.reason,detail:l.url,
        priority:0,href:review('despues-del-clic'),action:'Revisar destino'});
    }
  }
  return [...rows.values()];
}

export function missingSignals(signals:AccountSignalsView|null){
  if(!signals) return ['señales'];
  return [signals.calls?.ok===false && 'llamadas',signals.leadForms?.ok===false && 'formularios'].filter(Boolean);
}
