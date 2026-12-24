import 'server-only';

// Módulo Google Ads · escrituras acotadas del paquete C (aprobado por Enric el 29 nov 2026; diseño «Paso escritura» con
// la auditoría E.11) y, desde el 30 nov, SOLO con confirmación humana previa (diseño «Conexión OAuth y bloqueo de
// escrituras», G2). Enric: «a menos que autoricemos un cambio con confirmación previa, que no se haga ningún cambio en
// Google Ads; la IA nunca; de momento solo humanos modifican».
//
// Cada escritura va en DOS pasos hechos por la misma persona en el panel:
//  1. «Aplicar» → `plan…` lee lo que haga falta en vivo, pasa todas las barreras y arma las operaciones EXACTAS (con los
//     ids temporales). write-actions.ts lo guarda (write-confirm.ts) y la pantalla lo enseña en palabras.
//  2. «Confirmar» → `executeConfirmed` vuelve a pasar las barreras rehaciendo el plan con lo de ahora; si saliera distinto,
//     no escribe («Algo ha cambiado en la cuenta: vuelve a revisarlo»). Si sale igual, gasta el billete UNA vez (client.ts
//     fabrica la prueba sin la que `mutate` no sale) y ejecuta LAS OPERACIONES GUARDADAS, sin recalcular.
// Lo que se puede escribir no cambia: negativas aprobadas en listas «[Kijutech]» (decisión 9), deshacerlas, y pausar o
// reanudar una campaña por página caída (decisión 10a), que ahora la tarea del planificador solo PROPONE
// (pause-proposals.ts). Todo apagado por defecto (interruptor general, por capacidad y por cuenta). Cada escritura deja
// su fila en ads_write_log con quién la confirmó y el billete. Antes de la real, `validateOnly`. En simulado nunca sale.
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { maskSecret } from '@/lib/auth/mask';
import { reportError } from '@/lib/core/errors';
import { recordExecution, telegramOutbound } from '@/lib/core/capabilities';
import { AdsApiError, consumeWriteTicket, forgetAdsToken, runMutate, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { randomBytes } from 'node:crypto';
import { Q, execq } from '@/lib/ads/queries';
import { fixtureOps } from '@/lib/ads/execution/trial-fixtures';
import { fixtureChecks } from '@/lib/ads/execution/trial-fixture-checks';
import { fixtureInventory } from '@/lib/ads/execution/trial-inventory';
import { SNAPSHOT_GAQL } from '@/lib/ads/transport/snapshot';
import { trialReadback } from '@/lib/ads/execution/trial-readback';
import { trialChecks } from '@/lib/ads/execution/trial-checks';
import { readDeviceIds,deviceChecks } from '@/lib/ads/execution/trial-devices';
import { exclusionCheck } from '@/lib/ads/execution/trial-exclusions';
import { coverageChecks,verifiedCountries } from '@/lib/ads/execution/trial-coverage';
import { PQ,parsePlanGeoNames } from '@/lib/ads/plan-queries';
import { pausedPlan } from '@/lib/ads/execution/trial-plan';
import { buildPpc,ppcInput,protectedCampaign } from '@/lib/ads/ppc-plan';
import { readPpc,resolvePpcName } from '@/lib/ads/ppc-read';
import { classCap } from '@/lib/ads/quota';
import { verifiedPpc } from '@/lib/ads/ppc-verify';
import type { PpcInventory } from '@/lib/ads/ppc-types';
import { adCheckScope,adChecks,adInventory } from '@/lib/ads/paused-ad-check';
import { trialTarget } from '@/lib/ads/execution/trial-target';
import { trialDate } from '@/lib/ads/execution/trial-date';
import { fichaFor } from '@/lib/ads/audit';
import { classifyLanding } from '@/lib/ads/finding-rules';
import { formatCustomerId, keyHint, pacificDay, parseServiceAccountKey, type ServiceAccountKey } from '@/lib/ads/rules';
import * as store from '@/lib/ads/store';
import * as ts from '@/lib/ads/term-store';
import * as ws from '@/lib/ads/write-store';
import { getPlan, linkPlanWrite, setPlanStatus, type WritePlanInput } from '@/lib/ads/write-confirm';
import { TQ, parseKeywords } from '@/lib/ads/term-queries';
import { normTerm, proposalKey } from '@/lib/ads/term-rules';
import { maybeCloseBatch } from '@/lib/ads/terms';
import { WQ, parseExisting, parseLiveCampaigns } from '@/lib/ads/write-queries';
import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { browserProbe, panelLink, simPageCheckers, writerEmailFor, type Probe } from '@/lib/ads/pause-proposals';
import { MAX_TOOL_LISTS_ACCOUNT, checkApplyRequest, negativeConflicts, opsHash, probeVerdict, toolListName, type MutateOperation, type ProtectionCtx } from '@/lib/ads/write-rules';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import type { AdsAccount, AdsWriteConfirmationRow, AdsWriteSettingsRow } from '@/lib/db/schema';

export class AdsWriteError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsWriteError';
  }
}

export const WRITE_LIMITS = { maxNegativesPerClick: { min: 1, max: 500 }, maxPausesPerDay: { min: 0, max: 10 } };
type Who = { id: number; name: string | null; email: string };
const who = (u: Who) => (u.name || u.email).slice(0, 120);
const errMsg = (e: unknown) => (e instanceof AdsWriteError ? e.userMessage : e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).');

// --- Ajustes (super_admin desde el 30 nov: G3) ----------------------------------------------------------------------------

export type PublicWriteSettings = {
  writesEnabled: boolean;
  negativesEnabled: boolean;
  pauseEnabled: boolean;
  maxNegativesPerClick: number;
  maxPausesPerDay: number;
  controlUrl: string;
  writerUserIds: number[];
  hasWriteCredentials: boolean;
  writeCredentialsHint: string | null;
  writeCredentialsAddedAt: string | null;
  enabledAt: string | null;
};

export function publicWriteSettings(r: AdsWriteSettingsRow | null): PublicWriteSettings {
  return {
    writesEnabled: r?.writesEnabled ?? false,
    negativesEnabled: r?.negativesEnabled ?? false,
    pauseEnabled: r?.pauseEnabled ?? false,
    maxNegativesPerClick: r?.maxNegativesPerClick ?? 100,
    maxPausesPerDay: r?.maxPausesPerDay ?? 3,
    controlUrl: r?.controlUrl ?? 'https://www.google.com/',
    writerUserIds: r?.writerUserIds ?? [],
    hasWriteCredentials: Boolean(r?.writeCredentialsEncrypted),
    writeCredentialsHint: r?.writeCredentialsHint ?? null,
    writeCredentialsAddedAt: r?.writeCredentialsAddedAt?.toISOString() ?? null,
    enabledAt: r?.enabledAt?.toISOString() ?? null
  };
}

/** Guarda la clave de la cuenta de servicio de ESCRITURA (alternativa de «Avanzado»: sin «Conectar con Google»). Cifrada. */
export async function saveWriteCredentials(tenantId: string, text: string, user: Who): Promise<{ hint: string }> {
  const parsed = parseServiceAccountKey(String(text ?? '').trim());
  if (!parsed.ok) throw new AdsWriteError(parsed.error);
  const readRow = await store.getSettingsRow(tenantId);
  if (readRow?.credentialsEncrypted && readRow.credentialsIv) {
    try {
      const readKey = JSON.parse(decrypt(readRow.credentialsEncrypted, readRow.credentialsIv)) as ServiceAccountKey;
      if (readKey.clientEmail === parsed.key.clientEmail) throw new AdsWriteError('Esa es la cuenta de servicio de LECTURA: la escritura va con otra cuenta de servicio (la de lectura nunca se sube de rol).');
    } catch (e) {
      if (e instanceof AdsWriteError) throw e;
    }
  }
  const { encrypted, iv } = encrypt(JSON.stringify(parsed.key));
  const hint = keyHint(parsed.key, maskSecret);
  await ws.upsertWriteSettings(tenantId, { writeCredentialsEncrypted: encrypted, writeCredentialsIv: iv, writeCredentialsHint: hint, writeCredentialsEmail: parsed.key.clientEmail.slice(0, 255), writeCredentialsAddedAt: new Date(), updatedBy: who(user) });
  forgetAdsToken(parsed.key);
  return { hint };
}

export async function removeWriteCredentials(tenantId: string, user: Who): Promise<void> {
  const readRow = await store.getSettingsRow(tenantId);
  const oauth = readRow?.connectionKind === 'oauth';
  await ws.upsertWriteSettings(tenantId, { writeCredentialsEncrypted: null, writeCredentialsIv: null, writeCredentialsHint: null, writeCredentialsEmail: null, writeCredentialsAddedAt: null, ...(oauth ? {} : { writesEnabled: false }), updatedBy: who(user) });
}

export type WriteSettingsInput = { writesEnabled?: boolean; negativesEnabled?: boolean; pauseEnabled?: boolean; maxNegativesPerClick?: number; maxPausesPerDay?: number; controlUrl?: string; writerUserIds?: number[] };

export async function saveWriteSettings(tenantId: string, input: WriteSettingsInput, user: Who): Promise<void> {
  const row = await ws.getWriteSettings(tenantId);
  const readRow = await store.getSettingsRow(tenantId);
  const patch: Parameters<typeof ws.upsertWriteSettings>[1] = { updatedBy: who(user) };
  if (input.writesEnabled !== undefined) {
    if (input.writesEnabled) {
      if (!readRow || readRow.authMode === 'none') throw new AdsWriteError('Conecta antes Google Ads («Conectar con Google» o «SIM»).');
      if (readRow.authMode !== 'sim' && readRow.connectionKind !== 'oauth' && !row?.writeCredentialsEncrypted) throw new AdsWriteError('Sin «Conectar con Google», la escritura necesita la clave de una cuenta de servicio de escritura (Avanzado).');
      patch.enabledBy = user.id;
      patch.enabledAt = new Date();
    }
    patch.writesEnabled = Boolean(input.writesEnabled);
  }
  if (input.negativesEnabled !== undefined) patch.negativesEnabled = Boolean(input.negativesEnabled);
  if (input.pauseEnabled !== undefined) patch.pauseEnabled = Boolean(input.pauseEnabled);
  const lim = (v: number | undefined, l: { min: number; max: number }, label: string) => {
    if (v === undefined) return undefined;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < l.min || n > l.max) throw new AdsWriteError(`«${label}» va de ${l.min} a ${l.max}.`);
    return n;
  };
  const a = lim(input.maxNegativesPerClick, WRITE_LIMITS.maxNegativesPerClick, 'Negativas por clic');
  if (a !== undefined) patch.maxNegativesPerClick = a;
  const b = lim(input.maxPausesPerDay, WRITE_LIMITS.maxPausesPerDay, 'Campañas pausadas al día');
  if (b !== undefined) patch.maxPausesPerDay = b;
  if (input.controlUrl !== undefined) {
    const u = String(input.controlUrl).trim();
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(u) || u.length > 300) throw new AdsWriteError('La URL de control va como https://… (una web que siempre responde).');
    patch.controlUrl = u;
  }
  if (input.writerUserIds !== undefined) {
    const ids = [...new Set(input.writerUserIds.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 20);
    patch.writerUserIds = ids;
  }
  await ws.upsertWriteSettings(tenantId, patch);
}

/** Interruptor por cuenta de Ads. Encenderlo exige la fecha en que se avisó al cliente (10a: «avisar antes a los clientes»). */
export async function setAccountWrites(tenantId: string, accountId: string, enabled: boolean, clientNotifiedOn: string | null, user: Who): Promise<void> {
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsWriteError('Esa cuenta no existe.');
  const d = clientNotifiedOn ? String(clientNotifiedOn).slice(0, 10) : null;
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new AdsWriteError('La fecha va como AAAA-MM-DD.');
  if (enabled && !acc.simulated && !d) throw new AdsWriteError('Antes de activar las escrituras en esta cuenta, avisa al cliente de que existen (negativas y pausa por página caída, siempre confirmadas por una persona) y apunta la fecha.');
  await ws.setWriteAccount(tenantId, acc.id, { enabled: Boolean(enabled), clientNotifiedOn: d, updatedBy: user.id });
}

// --- Contexto común -------------------------------------------------------------------------------------------------------

type Ctx = { conn: AdsConnection; key: ServiceAccountKey | null; writerEmail: string | null; settings: AdsWriteSettingsRow; acc: AdsAccount };

/** Comprueba los interruptores y devuelve la conexión de escritura. `capability` null = solo el general y la cuenta. */
async function writeContext(tenantId: string, accountId: string, capability: 'negativas' | 'pausa' | null, opts: { ignoreMaster?: boolean } = {}): Promise<Ctx> {
  const settings = await ws.getWriteSettings(tenantId);
  // `ignoreMaster` (solo para REANUDAR lo que pausó la herramienta: E.11 I8): no exige interruptores, para que apagar
  // nunca deje una campaña parada sin forma de volver. Sigue haciendo falta la confirmación de una persona.
  if (!settings || (!settings.writesEnabled && !opts.ignoreMaster)) throw new AdsWriteError('Las escrituras en Google Ads están apagadas (Ajustes de Google Ads → Escrituras).');
  if (!opts.ignoreMaster && capability === 'negativas' && !settings.negativesEnabled) throw new AdsWriteError('«Negativas con un clic» está apagado (Ajustes → Escrituras).');
  if (!opts.ignoreMaster && capability === 'pausa' && !settings.pauseEnabled) throw new AdsWriteError('«Pausa de emergencia» está apagada (Ajustes → Escrituras).');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsWriteError('Esa cuenta no existe.');
  const sw = (await ws.writeAccounts(tenantId)).get(acc.id);
  if (!sw?.enabled && !opts.ignoreMaster) throw new AdsWriteError('Las escrituras están apagadas en esta cuenta (Ajustes → Escrituras → cuentas).');
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) throw new AdsWriteError(reason ?? 'Google Ads no está configurado.');
  if (acc.simulated !== (conn.mode === 'sim')) throw new AdsWriteError('Cuenta de otro modo (simulado o real).');
  let key: ServiceAccountKey | null = null;
  if (conn.mode === 'service_account') {
    if (!settings.writeCredentialsEncrypted || !settings.writeCredentialsIv) throw new AdsWriteError('Falta la clave de la cuenta de servicio de escritura (o «Conectar con Google»).');
    try {
      key = JSON.parse(decrypt(settings.writeCredentialsEncrypted, settings.writeCredentialsIv)) as ServiceAccountKey;
    } catch {
      throw new AdsWriteError('No se pudo leer la clave de escritura guardada: vuelve a pegarla.');
    }
  }
  return { conn, key, writerEmail: conn.mode === 'service_account' ? (key?.clientEmail ?? null) : writerEmailFor(conn, settings), settings, acc };
}

const usage = (tenantId: string, now: Date) => (n: number) => ws.bumpUsageBy(tenantId, pacificDay(now), n);
/** La pausa y la reanudación tienen una reserva por encima del tope de la descarga (E.11 I6). */
const reserveBudget = (conn: AdsConnection) => Math.round(conn.dailyOpsBudget * 1.1) + 50;

/**
 * Gasta el billete UNA vez (antes y fuera de los reintentos) y escribe: primero `validateOnly`, después la real, las dos
 * con la misma prueba de confirmación. Las operaciones son las GUARDADAS en el plan.
 */
async function confirmedMutate(ctx: Ctx, plan: AdsWriteConfirmationRow, ops: MutateOperation[], now: Date, reserve = false) {
  const proof = await consumeWriteTicket(ctx.conn, plan.id, ctx.acc.customerId, ops);
  const budget = reserve ? reserveBudget(ctx.conn) : ctx.conn.dailyOpsBudget;
  const base = { now, countUsage: usage(ctx.conn.tenantId, now), budget };
  await runMutate(ctx.conn, ctx.key, ctx.acc.customerId, ops, proof, { ...base, validateOnly: true });
  if(plan.kind==='crear_prueba'||plan.kind==='retirar_prueba'){
    // Durante la validación externa el usuario puede haber editado la cuenta.
    await verifyFixtureScope(ctx,plan);
  }
  return runMutate(ctx.conn, ctx.key, ctx.acc.customerId, ops, proof, { ...base, validateOnly: false });
}

async function ensureWriter(tenantId: string, user: Who): Promise<void> {
  const s = await ws.getWriteSettings(tenantId);
  if (!s?.writerUserIds?.includes(user.id)) throw new AdsWriteError('No estás en la lista de personas que pueden escribir en Google Ads (la pone el superadministrador en Ajustes → Escrituras).');
}

export type PlanOpts = { now?: Date; fetcher?: Fetcher; probe?: Probe };
type Plan = WritePlanInput & { ctx: Ctx; inventory?:PpcInventory };

type FixtureAction='crear_prueba'|'retirar_prueba';
type FixtureCopy={campaign:string;group:string;writeId:string;fixture:{tag:string;names:string[]}};

async function verifyFixtureScope(ctx:Ctx,plan:AdsWriteConfirmationRow){
  const {tenantId,accountId,customerId}=plan;
  const copy=plan.context.copy as FixtureCopy;
  const receipt=await ws.trialReceipt(tenantId,accountId);
  if(!receipt||receipt.id!==copy.writeId||receipt.resources.campaign!=='customers/'+customerId+'/campaigns/'+copy.campaign||
     receipt.resources.group!=='customers/'+customerId+'/adGroups/'+copy.group)
    throw new AdsWriteError('Ha cambiado el recibo de la copia.');
  const {campaign,group,budget}=receipt.resources;
  const original=(plan.context.before as {campaigns:{id:string}[]}).campaigns.map(c=>c.id).filter(id=>id!==copy.campaign);
  const names=await readFixtures(ctx,copy.campaign,copy.group,copy.fixture.tag);
  const q=SNAPSHOT_GAQL.adGroups([copy.campaign]);
  const groups=await runQuery(ctx.conn,customerId,execq(q.key,q.gaql),{person:true});
  const budgets=await runQuery(ctx.conn,customerId,Q.budgets(),{person:true});
  const live=await runQuery(ctx.conn,customerId,Q.campaigns(),{person:true});
  if(opsHash(names)!==opsHash(copy.fixture.names)||
     !trialReadback(customerId,String(plan.context.label),original,{campaign,group,budget},live,groups,budgets))
    throw new AdsWriteError('La copia ha cambiado durante la validación. Escritura cancelada.');
}

async function readFixtures(ctx:Ctx,campaign:string,group:string,tag:string){
  const customer=ctx.acc.customerId;
  fixtureOps(customer,campaign,group,tag);
  const q=SNAPSHOT_GAQL.criteria([campaign]);
  const rows=await runQuery(ctx.conn,customer,execq(q.key,q.gaql),{person:true});
  readDeviceIds(rows,customer,campaign);
  const locations=rows.filter(r=>(r.campaignCriterion as Record<string,unknown>).type==='LOCATION');
  if(rows.length!==locations.length+3)throw new AdsWriteError('La programación de la copia ha cambiado.');
  const keywords=await runQuery(ctx.conn,customer,TQ.trialKeywords(campaign,group),{person:true});
  const ads=await runQuery(ctx.conn,customer,Q.adPolicies(),{person:true});
  if(ads.some(r=>(r.campaign as Record<string,unknown>).id===campaign))
    throw new AdsWriteError('La copia contiene anuncios. Ensayo bloqueado.');
  const names=fixtureInventory(customer,campaign,group,tag,locations,keywords);
  if(!names)throw new AdsWriteError('El inventario no coincide con los cuatro recursos de prueba.');
  return names;
}

export async function planTrial(tenantId:string,user:Who,accountId:string,
  label='Brain-LAB-'+randomBytes(12).toString('hex'),create=false,checks:boolean|'devices'|'coverage'|'placement'|'apps'|'verify'|FixtureAction|'pausedAds'=false):Promise<Plan> {
  await ensureWriter(tenantId,user);
  if(process.env.BASE_URL!=='http://127.0.0.1:3217'||process.env.ADS_TRIAL_TENANT!==tenantId)
    throw new AdsWriteError('El laboratorio local está desactivado.');
  const ctx=await writeContext(tenantId,accountId,null);
  if(!ctx.acc.simulated){
    const sw=(await ws.writeAccounts(tenantId)).get(accountId);
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
    if(!sw?.enabled||!trialDate(sw.clientNotifiedOn,today))throw new AdsWriteError('Falta una fecha válida de aviso al cliente.');
  }
  const {customerId}=ctx.acc;
  const config={trial:process.env.ADS_TRIAL_CUSTOMER,analysis:process.env.ADS_ANALYSIS_CUSTOMER};
  const scope=checks==='pausedAds'?adCheckScope(customerId):null;
  if(!config.trial||!config.analysis||(checks==='pausedAds'?(!scope||create||ctx.acc.simulated):!trialTarget(config,customerId)))
    throw new AdsWriteError('La cuenta no pertenece al laboratorio.');
  const checkedAt=Date.now();
  const rows=await runQuery(ctx.conn,customerId,Q.customer(),{person:true});
  const c=rows[0]?.customer as Record<string,unknown>|undefined;
  if(rows.length!==1||c?.id!==customerId||c.currencyCode!=='EUR'||c.manager!==false||
     c.testAccount!==false||c.status!=='ENABLED') throw new AdsWriteError('Cuenta sin verificar.');
  const live=await runQuery(ctx.conn,customerId,Q.campaigns(),{person:true});
  const campaigns=live.map(row=>{
    const campaign=row.campaign as Record<string,unknown>;
    if(!checks&&campaign?.name===label) throw new AdsWriteError('El nombre del laboratorio ya existe.');
    return {id:typeof campaign?.id==='string'?campaign.id:'',status:campaign?.status as string};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  const before={customer:customerId,campaigns,checkedAt};
  if(scope){
    const campaign=live.find(x=>(x.campaign as {id:string}).id===scope.campaign)?.campaign as {name:string;status:string}|undefined;
    if(campaign?.status!=='PAUSED')throw new AdsWriteError('La campaña debe estar pausada.');
    const rows=await runQuery(ctx.conn,customerId,execq('exec_snapshot_adGroups',
      `SELECT campaign.id, campaign.status, ad_group.id, ad_group_ad.status, ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.ad.final_urls FROM ad_group_ad WHERE campaign.id = ${scope.campaign} AND ad_group.id = ${scope.group} AND campaign.status = 'PAUSED' AND ad_group_ad.status = 'ENABLED'`), { person: true });
    const enabled=adInventory(scope,rows);
    return {ctx,kind:'laboratorio',accountId,customerId,operations:adChecks(scope,enabled),
      context:{before,label:'paused-ads',currency:'EUR',enabled},
      summary:'Solo validar anuncios · '+formatCustomerId(customerId),
      lines:[campaign.name+' · pausada · grupo '+scope.group,'47 · Simular pausa del anuncio '+scope.pause+' (ensayo, sin diagnóstico de rendimiento).',
        '57 · Variante pausada a partir de '+scope.source,scope.currentUrl+' → '+scope.finalUrl,...scope.headlines,...scope.descriptions,
        'Google comprobará las dos operaciones sin modificar la cuenta.']};
  }
  if(checks){
    if(create)throw new AdsWriteError('No se puede crear y probar en el mismo plan.');
    const write=await ws.trialReceipt(tenantId,accountId);
    if(!write?.confirmationId) throw new AdsWriteError('No hay un alta verificada.');
    const receipt=await getPlan(tenantId,write.confirmationId);
    if(!receipt||receipt.kind!=='alta_lab'||receipt.status!=='consumida'||receipt.writeId!==write.id||
       receipt.accountId!==accountId||receipt.customerId!==customerId||receipt.userId!==write.confirmedBy||
       opsHash(receipt.operations)!==receipt.opsHash)throw new AdsWriteError('No se pudo verificar el recibo del alta.');
    const {campaign,group,budget}=write.resources;
    const campaignId=campaign.split('/').pop()!,groupId=group.split('/').pop()!;
    const query=SNAPSHOT_GAQL.adGroups([campaignId]);
    const groups=await runQuery(ctx.conn,customerId,execq(query.key,query.gaql),{person:true});
    const budgets=await runQuery(ctx.conn,customerId,Q.budgets(),{person:true});
    const ids=(receipt.context.before as {campaigns:{id:string}[]}).campaigns.map(c=>c.id);
    const name=String(receipt.context.label);
    if(!trialReadback(customerId,name,ids,{campaign,group,budget},live,groups,budgets)||
       !pausedPlan({trial:config.trial,analysis:config.analysis},before,name,Date.now()))
      throw new AdsWriteError('El alta ya no coincide con la cuenta. Pruebas bloqueadas.');
    if(checks==='crear_prueba'||checks==='retirar_prueba'||checks==='verify'){
      const remove=checks!=='crear_prueba';
      const log=await ws.fixtureLog(tenantId,accountId);
      const tag=name.slice(-12);
      const names=await readFixtures(ctx,campaignId,groupId,tag);
      if(remove){
        const source=log[0];
        if(log.length!==1||source.origin!=='crear_prueba'||!source.confirmationId||names.length!==4||
           opsHash(source.responses.map(r=>r.resourceName))!==opsHash(names))
          throw new AdsWriteError('Falta el recibo exacto de los recursos que se retirarían.');
        const origin=await getPlan(tenantId,source.confirmationId);
        if(!origin||origin.kind!=='crear_prueba'||origin.writeId!==source.id||origin.status!=='consumida'||
          origin.userId!==source.confirmedBy||origin.customerId!==customerId||origin.accountId!==accountId||
          origin.opsHash!==opsHash(fixtureOps(customerId,campaignId,groupId,tag)))
          throw new AdsWriteError('No se pudo contrastar el alta de los cuatro recursos.');
      }else{
        if(log.length||names.length)throw new AdsWriteError('El ensayo ya existe o está pendiente de revisión.');
        if(!verifiedCountries(parsePlanGeoNames(await runQuery(ctx.conn,customerId,PQ.geoNames(['2724','2620']),{person:true}))))
          throw new AdsWriteError('No se pudieron comprobar las dos ubicaciones.');
      }
      if(checks==='verify')return {ctx,kind:'laboratorio',accountId,customerId,
        operations:fixtureChecks(customerId,campaignId,groupId,tag,names),
        context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id,fixture:{tag,names}}},
        summary:'Validar cinco cambios sin aplicarlos · '+formatCustomerId(customerId),
        lines:[name,'Retirar España y ajustar la puja en Portugal un −10 %.',
          'Comprobar pausa, concordancia exacta y CPC de 0,09 € en las palabras de prueba.',
          'Las palabras ya están pausadas. Esta prueba solo valida la solicitud.']};
      return {ctx,kind:checks,accountId,customerId,operations:fixtureOps(customerId,campaignId,groupId,tag,remove?names:undefined),
        context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id,fixture:{tag,names}}},
        summary:(remove?'Retirar':'Crear')+' cuatro recursos en Google Ads · '+formatCustomerId(customerId),
        lines:[name,'Ubicaciones de la campaña pausada: España y Portugal.',
          'Palabras de frase en pausa a 0,10 €: “ensayo brain '+tag+' uno” y “ensayo brain '+tag+' dos”.',
          remove?'Se retirarán únicamente los cuatro recursos del recibo.':'Es una escritura real. La retirada requiere otra confirmación.',
          'Sin anuncios ni activación de la campaña o del grupo.']};
    }
    if(checks==='placement'||checks==='apps'){
      const target=checks==='placement'?'del dominio example.org':'de la categoría Juegos (60008)';
      return {ctx,kind:'laboratorio',accountId,customerId,operations:exclusionCheck(customerId,campaignId,checks),
        context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id,exclusion:checks}},
        summary:'Validar la exclusión '+target+' · '+formatCustomerId(customerId),
        lines:[name,'Solo se comprueba la compatibilidad. No se aplica la exclusión ni se activa ninguna red.']};
    }
    if(checks==='devices'||checks==='coverage'){
      const q=SNAPSHOT_GAQL.criteria([campaignId]);
      const rows=await runQuery(ctx.conn,customerId,execq(q.key,q.gaql),{person:true});
      let devices:string[];
      try { devices=readDeviceIds(rows,customerId,campaignId); }
      catch { throw new AdsWriteError('No se han verificado los tres dispositivos con su puja inicial.'); }
      if(checks==='coverage'){
        if(rows.length!==3)throw new AdsWriteError('La copia ya tiene segmentación adicional.');
        const countries=parsePlanGeoNames(await runQuery(ctx.conn,customerId,PQ.geoNames(['2724','2620']),{person:true}));
        if(!verifiedCountries(countries))throw new AdsWriteError('No se han verificado las ubicaciones del ensayo.');
        return {ctx,kind:'laboratorio',accountId,customerId,operations:coverageChecks(customerId,campaignId,groupId),
          context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id,devices,coverage:true}},
          summary:'Validar horarios, zonas y pujas sin aplicarlos · '+formatCustomerId(customerId),
          lines:[name,'Lunes a sábado excepto de 14 a 17 h. Domingo excluido. Puja −20 % de 20 a 24 h.',
            'Incluir España, excluir Portugal y subir el CPC del grupo de 0,10 € a 0,11 €.',
            'Ejemplos de prueba. Google solo comprobará la compatibilidad de las 21 instrucciones.']};
      }
      return {ctx,kind:'laboratorio',accountId,customerId,operations:deviceChecks(customerId,campaignId,devices),
        context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id,devices}},
        summary:'Validar ajustes por dispositivo sin aplicarlos · '+formatCustomerId(customerId),
        lines:[name,'Móvil −10 %, ordenador +10 % y exclusión de tabletas.',
          'Solo se comprueba la compatibilidad con Google. No se modificarán las pujas.']};
    }
    return {ctx,kind:'laboratorio',accountId,customerId,operations:trialChecks(customerId,campaignId,groupId),
      context:{before,label:name,currency:'EUR',copy:{campaign:campaignId,group:groupId,writeId:write.id}},
      summary:'Validar 13 cambios sin aplicarlos · '+formatCustomerId(customerId),
      lines:[name,'Horario de 07:00 a 24:00 los siete días.',
        'Negativas de campaña: [curso demo gratuito], “formacion demo” y [empleo demo].',
        'Palabra clave pausada [servicio demo]. CPC del grupo de 0,10 € a 0,09 €.',
        'Presencia física, sin socios de búsqueda ni Display. Solo validación.']};
  }
  const draft=pausedPlan({trial:config.trial,analysis:config.analysis},before,label,Date.now());
  if(!draft) throw new AdsWriteError('No se han podido verificar todas las campañas en pausa.');
  return {ctx,kind:create?'alta_lab':'laboratorio',accountId,customerId,operations:draft.mutateOperations,
    context:{before,label,currency:'EUR'},summary:(create?'Crear campaña de prueba en pausa · ':'Validar en Google Ads sin aplicar cambios · ')+formatCustomerId(customerId),
    lines:[label,'Campaña de búsqueda y grupo en pausa, sin anuncios.',
      'Presupuesto independiente de 1 €/día y CPC manual de 0,10 €.',
      create?'Se crearán tres recursos reales. No se activará la campaña.':'Solo validación, sin gasto.']};
}

// --- 1. Negativas con un clic (decisión 9) ------------------------------------------------------------------------------

/** «Aplicar»: arma el plan de las negativas aprobadas de UNA cuenta (todas las barreras; nada se escribe). */
export async function planNegatives(tenantId: string, user: Who, proposalIds: string[], opts: PlanOpts = {}): Promise<Plan> {
  const now = opts.now ?? new Date();
  await ensureWriter(tenantId, user);
  const settings = await ws.getWriteSettings(tenantId);
  const found = await ws.proposalsWithBatch(tenantId, proposalIds);
  const shape = checkApplyRequest(proposalIds, found, settings?.maxNegativesPerClick ?? 100, now);
  if (!shape.ok) throw new AdsWriteError(shape.error);
  const ctx = await writeContext(tenantId, shape.accountId, 'negativas');
  const inflight = await ws.inflightProposalIds(tenantId, [ctx.acc.id]);
  if (found.some((p) => inflight.has(p.id))) throw new AdsWriteError('Alguna ya se está aplicando ahora mismo.');

  // Fuente de términos sana (los intocables salen de ahí).
  const st = await ts.termAccount(tenantId, ctx.acc.id);
  if (!st?.lastOkAt || now.getTime() - st.lastOkAt.getTime() > 3 * 86_400_000) throw new AdsWriteError('Los términos de esta cuenta no se han descargado bien en 3 días: no se puede comprobar que ninguna negativa toque algo protegido.');

  // «Nunca un término protegido», recalculado ahora (no lo que pintó la pantalla).
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(ctx.conn, ctx.acc.customerId, q, { now, person: true });
  const ficha = await fichaFor(tenantId, ctx.acc, now);
  const rules = await ts.termRules(tenantId, ctx.acc.id);
  let keywords: Map<string, string[]> | null = null;
  try {
    keywords = new Map();
    for (const k of parseKeywords(await run(TQ.keywords()))) (keywords.get(k.campaignNativeId) ?? keywords.set(k.campaignNativeId, []).get(k.campaignNativeId)!).push(k.text);
  } catch {
    keywords = null;
  }
  const prot: ProtectionCtx = {
    fragments: [...rules.filter((r) => r.kind === 'protegido').map((r) => ({ value: r.valueNorm, why: 'lista «protegidos»' })), ...(ficha?.brands ?? []).map((b) => normTerm(b)).filter((b) => b.length >= 3).map((b) => ({ value: b, why: 'marca de la ficha' }))],
    terms: await ws.untouchableTerms(tenantId, ctx.acc.id),
    keywords
  };
  // Dos propuestas iguales (texto, concordancia y campaña) en un clic harían fallar la petición entera (revisor, menor).
  const keysSeen = new Set<string>();
  for (const p of found) {
    const k = proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId });
    if (keysSeen.has(k)) throw new AdsWriteError(`«${p.text}» está repetida en la selección: aplícala una sola vez.`);
    keysSeen.add(k);
  }
  const conflicts = found.map((p) => ({ p, why: negativeConflicts(p, prot) })).filter((x) => x.why);
  if (conflicts.length) throw new AdsWriteError(`No se aplica nada: ${conflicts.slice(0, 3).map((x) => `«${x.p.text}» ${x.why}`).join('; ')}${conflicts.length > 3 ? ` y ${conflicts.length - 3} más` : ''}. Sácalas del lote o revísalas.`);

  // Campañas reales: existen, no eliminadas y de Búsqueda.
  const campIds = [...new Set(found.map((p) => p.campaignNativeId!))].sort();
  const live = new Map(parseLiveCampaigns(await run(WQ.campaigns(campIds))).map((c) => [c.nativeId, c]));
  for (const id of campIds) {
    const c = live.get(id);
    if (!c || c.status === 'REMOVED') throw new AdsWriteError(`La campaña ${id} ya no existe en Google Ads.`);
    if (c.channelType !== 'SEARCH') throw new AdsWriteError(`«${c.name ?? id}» no es de Búsqueda: sus negativas se pegan a mano.`);
  }

  // Listas de la herramienta: las que ya hay deben seguir como las dejamos (existen y vinculadas solo a su campaña).
  const lists = new Map((await ws.toolLists(tenantId, ctx.acc.id)).map((l) => [l.campaignNativeId, l]));
  const mine = campIds.map((id) => lists.get(id)).filter((l): l is NonNullable<typeof l> => Boolean(l));
  if (mine.length) {
    const sets = new Set(parseExisting(await run(WQ.sharedSets(ctx.acc.customerId, mine.map((l) => l.sharedSetResource))), 'sharedSet').map((x) => x.resourceName));
    const links = parseExisting(await run(WQ.campaignSharedSets(ctx.acc.customerId, mine.map((l) => l.sharedSetResource))), 'campaignSharedSet');
    for (const l of mine) {
      const ls = links.filter((x) => x.sharedSet === l.sharedSetResource);
      const ok = sets.has(l.sharedSetResource) && ls.length === 1 && ls[0].campaign === `customers/${ctx.acc.customerId}/campaigns/${l.campaignNativeId}`;
      if (!ok) throw new AdsWriteError(`La lista «${l.name}» ya no está como la dejó la herramienta (alguien la borró, la desvinculó o la vinculó a otra campaña). No se aplica nada: revísala en Google Ads.`);
    }
  }
  const newCamps = campIds.filter((id) => !lists.has(id));
  if (newCamps.length) {
    const existing = parseExisting(await run(WQ.negativeLists()), 'sharedSet').length;
    if (existing + newCamps.length > MAX_TOOL_LISTS_ACCOUNT) throw new AdsWriteError(`La cuenta tiene ${existing} listas de exclusión; crear ${newCamps.length} más dejaría menos de 5 plazas libres para el equipo. Pega estas negativas a mano.`);
  }

  // Operaciones en UNA petición (todo o nada), con ids temporales para las listas nuevas. Orden estable (por id).
  const ordered = [...found].sort((a, b) => a.id.localeCompare(b.id));
  const cid = ctx.acc.customerId;
  const ops: MutateOperation[] = [];
  const setOf = new Map<string, string>();
  newCamps.forEach((id, i) => {
    const temp = `customers/${cid}/sharedSets/-${i + 1}`;
    setOf.set(id, temp);
    ops.push({ sharedSetOperation: { create: { resourceName: temp, name: toolListName(live.get(id)?.name ?? null, id), type: 'NEGATIVE_KEYWORDS' } } });
    ops.push({ campaignSharedSetOperation: { create: { campaign: `customers/${cid}/campaigns/${id}`, sharedSet: temp } } });
  });
  for (const id of campIds) if (lists.has(id)) setOf.set(id, lists.get(id)!.sharedSetResource);
  const critStart = ops.length;
  for (const p of ordered) ops.push({ sharedCriterionOperation: { create: { sharedSet: setOf.get(p.campaignNativeId!)!, keyword: { text: p.text, matchType: p.matchType } } } });

  const lines = campIds.map((id) => {
    const here = ordered.filter((p) => p.campaignNativeId === id);
    return `«${live.get(id)?.name ?? id}»: ${here.length} negativa${here.length === 1 ? '' : 's'}${newCamps.includes(id) ? ' (en una lista «[Kijutech] Negativas» nueva)' : ''} · ${here.slice(0, 12).map((p) => `${p.text} [${p.matchType === 'EXACT' ? 'exacta' : 'frase'}]`).join(' · ')}${here.length > 12 ? ` · y ${here.length - 12} más` : ''}`;
  });
  const approvers = [...new Set(found.map((p) => p.decidedBy))].join(', ');
  return {
    kind: 'negativas',
    accountId: ctx.acc.id,
    customerId: cid,
    operations: ops,
    summary: `Añadir ${ordered.length} negativa${ordered.length === 1 ? '' : 's'} en ${campIds.length} campaña${campIds.length === 1 ? '' : 's'} de ${ctx.acc.name ?? formatCustomerId(cid)} (${formatCustomerId(cid)}).`,
    lines,
    context: { proposalIds: ordered.map((p) => p.id), newCamps: newCamps.map((id) => ({ id, name: toolListName(live.get(id)?.name ?? null, id) })), critStart, campaigns: campIds.length, approvers },
    ctx
  };
}

/** «Deshacer»: plan para quitar EXACTAMENTE las negativas que creó una aplicación (las que sigan existiendo). */
export async function planUndo(tenantId: string, user: Who, writeId: string, opts: PlanOpts = {}): Promise<Plan> {
  const now = opts.now ?? new Date();
  await ensureWriter(tenantId, user);
  const w = await ws.getWrite(tenantId, writeId);
  if (!w || w.origin !== 'negativas') throw new AdsWriteError('Esa aplicación no existe.');
  if (w.undoneAt) throw new AdsWriteError('Ya está deshecha.');
  if (w.status !== 'aplicada' && w.status !== 'simulada') throw new AdsWriteError('Solo se deshace una aplicación que salió bien (una «incierta» se revisa en la cuenta).');
  const ctx = await writeContext(tenantId, w.accountId, 'negativas');
  const created = w.proposalIds.map((id) => ({ id, res: w.resources[id] })).filter((x) => x.res);
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(ctx.conn, ctx.acc.customerId, q, { now, person: true });
  const still = created.length ? new Set(parseExisting(await run(WQ.sharedCriteria(ctx.acc.customerId, created.map((x) => x.res))), 'sharedCriterion').map((x) => x.resourceName)) : new Set<string>();
  const toRemove = created.filter((x) => still.has(x.res));
  const ops: MutateOperation[] = toRemove.map((x) => ({ sharedCriterionOperation: { remove: x.res } }));
  const gone = created.length - toRemove.length;
  return {
    kind: 'deshacer',
    accountId: ctx.acc.id,
    customerId: ctx.acc.customerId,
    operations: ops,
    summary: toRemove.length ? `Quitar de Google Ads las ${toRemove.length} negativa${toRemove.length === 1 ? '' : 's'} que puso «${w.summary}».` : `Las negativas de «${w.summary}» ya no están en Google Ads: solo se marca como deshecha (no se escribe nada).`,
    lines: [`${toRemove.length} se quitan${gone ? `; ${gone} ya no estaba${gone === 1 ? '' : 'n'} (alguien la${gone === 1 ? '' : 's'} quitó antes)` : ''}. No se volverán a proponer en 90 días.`],
    context: { writeId: w.id, remove: toRemove.map((x) => ({ id: x.id, res: x.res })), gone },
    ctx
  };
}

// --- 2. Pausa de emergencia confirmada por una persona (decisión 10a, desde el 30 nov solo con confirmación) --------------

async function pageCheckers(acc: AdsAccount, conn: AdsConnection, opts: PlanOpts): Promise<{ fetcher: Fetcher; probe: Probe }> {
  if (opts.fetcher && opts.probe) return { fetcher: opts.fetcher, probe: opts.probe };
  if (conn.mode === 'sim') return simPageCheckers(acc.id);
  return { fetcher: opts.fetcher ?? safeFetcher, probe: opts.probe ?? browserProbe };
}

/** «Pausar campaña…» desde una propuesta: comprueba OTRA VEZ que la página sigue caída y la campaña activa. */
export async function planPause(tenantId: string, user: Who, proposalId: string, opts: PlanOpts = {}): Promise<Plan> {
  const now = opts.now ?? new Date();
  await ensureWriter(tenantId, user);
  const prop = await ws.getPauseProposal(tenantId, proposalId);
  if (!prop || prop.kind !== 'pausar' || prop.status !== 'abierta') throw new AdsWriteError('Esa propuesta de pausa ya no está abierta.');
  const ctx = await writeContext(tenantId, prop.accountId, 'pausa');
  const conn = { ...ctx.conn, dailyOpsBudget: reserveBudget(ctx.conn) };
  const live = parseLiveCampaigns(await runQuery(conn, ctx.acc.customerId, WQ.campaigns([prop.campaignNativeId]), { now, person: true }))[0];
  if (!live || live.status !== 'ENABLED') throw new AdsWriteError(`La campaña ya no está activa en Google Ads (${live?.status?.toLowerCase() ?? 'no existe'}): no hace falta pausarla.`);
  const { fetcher, probe } = await pageCheckers(ctx.acc, ctx.conn, opts);
  const evidence: string[] = [];
  // La misma dirección sin marcas de Google que usó la propuesta. Una no comprobable nunca cuenta como caída.
  const urls = prop.urls.map((raw) => {
    const t = checkableLandingUrl(raw);
    if (!t.ok) throw new AdsWriteError(`La página ${raw} no se puede comprobar: no se pausa.`);
    return t.url;
  });
  for (const url of urls.slice(0, 5)) {
    const again = await fetcher(url);
    if (classifyLanding({ status: again.status, error: again.error ?? null }) !== 'caida') throw new AdsWriteError(`La página ${url} vuelve a responder: no se pausa.`);
    const pr = await probe(url);
    if (probeVerdict({ lastCheckStatus: again.status ? String(again.status) : null }, pr) !== 'caida') throw new AdsWriteError(`La página ${url} responde como navegador (o hay un cortafuegos): no se pausa.`);
    evidence.push(`${url}: ${again.status || again.error || 'sin respuesta'}`);
  }
  const res = `customers/${ctx.acc.customerId}/campaigns/${prop.campaignNativeId}`;
  return {
    kind: 'pausar',
    accountId: ctx.acc.id,
    customerId: ctx.acc.customerId,
    operations: [{ campaignOperation: { update: { resourceName: res, status: 'PAUSED' }, updateMask: 'status' } }],
    summary: `Pausar la campaña «${live.name ?? prop.campaignName ?? prop.campaignNativeId}» de ${ctx.acc.name ?? formatCustomerId(ctx.acc.customerId)} porque su página no responde.`,
    lines: [...evidence, 'Cuando la página vuelva, la herramienta propondrá reanudarla (no lo hace sola).'],
    context: { proposalId: prop.id },
    ctx
  };
}

/** «Reanudar…»: de una propuesta de reanudar o de una pausa activa de la herramienta. Funciona con los interruptores apagados. */
export async function planResume(tenantId: string, user: Who, target: { proposalId?: string; pauseId?: string }, opts: PlanOpts = {}): Promise<Plan> {
  const now = opts.now ?? new Date();
  await ensureWriter(tenantId, user);
  let pauseId = target.pauseId ?? null;
  let proposalId: string | null = null;
  if (target.proposalId) {
    const prop = await ws.getPauseProposal(tenantId, target.proposalId);
    if (!prop || prop.kind !== 'reanudar' || prop.status !== 'abierta') throw new AdsWriteError('Esa propuesta de reanudar ya no está abierta.');
    proposalId = prop.id;
    pauseId = prop.emergencyPauseId;
  }
  const p = (await ws.pausesOf(tenantId, { status: ['activa'] })).find((x) => x.id === pauseId);
  if (!p) throw new AdsWriteError('Esa pausa ya no está activa.');
  const ctx = await writeContext(tenantId, p.accountId, null, { ignoreMaster: true });
  const live = parseLiveCampaigns(await runQuery({ ...ctx.conn, dailyOpsBudget: reserveBudget(ctx.conn) }, ctx.acc.customerId, WQ.campaigns([p.campaignNativeId]), { now, person: true }))[0];
  if (live?.status !== 'PAUSED') {
    await ws.updatePause(tenantId, p.id, { status: 'anulada', closedReason: `la campaña ya está ${live?.status?.toLowerCase() ?? 'desaparecida'} en Google Ads` });
    for (const x of (await ws.proposalsOfPause(tenantId, p.id)).filter((x) => x.status === 'abierta')) await ws.closePauseProposal(tenantId, x.id, { status: 'caducada', closedReason: 'la campaña ya no estaba pausada' }, now);
    throw new AdsWriteError(`La campaña ya no estaba pausada (${live?.status?.toLowerCase() ?? 'no existe'}): no se ha tocado.`);
  }
  const res = `customers/${ctx.acc.customerId}/campaigns/${p.campaignNativeId}`;
  return {
    kind: 'reanudar',
    accountId: ctx.acc.id,
    customerId: ctx.acc.customerId,
    operations: [{ campaignOperation: { update: { resourceName: res, status: 'ENABLED' }, updateMask: 'status' } }],
    summary: `Reanudar la campaña «${p.campaignName ?? p.campaignNativeId}» de ${ctx.acc.name ?? formatCustomerId(ctx.acc.customerId)} (la pausó la herramienta).`,
    lines: ['Si la página sigue caída, la campaña gastará sin poder convertir.'],
    context: { pauseId: p.id, proposalId },
    ctx
  };
}

/** Descartar una propuesta de pausa o de reanudar (no escribe nada). */
export async function discardPauseProposal(tenantId: string, user: Who, proposalId: string, now = new Date()): Promise<void> {
  const prop = await ws.getPauseProposal(tenantId, proposalId);
  if (!prop || prop.status !== 'abierta') throw new AdsWriteError('Esa propuesta ya no está abierta.');
  await ws.closePauseProposal(tenantId, prop.id, { status: 'descartada', decidedBy: user.id, closedReason: `descartada por ${who(user)}` }, now);
}

// --- Confirmar: ejecutar el plan guardado ---------------------------------------------------------------------------------

async function replan(tenantId: string, user: Who, plan: AdsWriteConfirmationRow, opts: PlanOpts): Promise<Plan> {
  const c = plan.context as { proposalIds?: string[]; writeId?: string; proposalId?: string | null; pauseId?: string | null };
  if(plan.kind==='ppc'){
    const next=await planPpc(tenantId,user,plan.accountId,plan.context.input);
    if(opsHash(plan.context)!==opsHash(next.context)) throw new AdsWriteError('Han cambiado los datos. Vuelve a revisar la propuesta.');
    return next;
  }
  if (plan.kind === 'negativas') return planNegatives(tenantId, user, c.proposalIds ?? [], opts);
  if (plan.kind === 'deshacer') return planUndo(tenantId, user, String(c.writeId ?? ''), opts);
  if (plan.kind === 'pausar') return planPause(tenantId, user, String(c.proposalId ?? ''), opts);
  if (plan.kind === 'laboratorio'||plan.kind==='alta_lab'||plan.kind==='crear_prueba'||plan.kind==='retirar_prueba') {
    const copy=plan.context.copy as {coverage?:boolean;exclusion?:'apps'|'placement'}|undefined;
    const checks=plan.context.label==="paused-ads"?"pausedAds":plan.kind==='crear_prueba'||plan.kind==='retirar_prueba'?plan.kind:
      copy&&Object.hasOwn(copy,'fixture')?'verify':copy?.exclusion==='placement'||copy?.exclusion==='apps'?copy.exclusion:copy?.coverage===true?'coverage':copy&&Object.hasOwn(copy,'devices')?'devices':Object.hasOwn(plan.context,'copy');
    const fresh=await planTrial(tenantId,user,plan.accountId,String(plan.context.label),plan.kind==='alta_lab',checks);
    if(plan.context.copy && opsHash(plan.context.copy)!==opsHash(fresh.context.copy))
      throw new AdsWriteError('Ha cambiado el recibo del laboratorio.');
    const previous=plan.context.before as {campaigns:unknown};
    const current=fresh.context.before as {campaigns:unknown};
    if(opsHash(previous.campaigns)!==opsHash(current.campaigns))
      throw new AdsWriteError('Ha cambiado el inventario de campañas.');
    return fresh;
  }
  if (plan.kind !== 'reanudar') throw new AdsWriteError('Tipo de plan desconocido.');
  return planResume(tenantId, user, c.proposalId ? { proposalId: c.proposalId } : { pauseId: String(c.pauseId ?? '') }, opts);
}

/**
 * «Confirmar»: misma persona que preparó el plan, sin caducar. Rehace el plan con lo de ahora (todas las barreras otra
 * vez) y solo si sale IGUAL gasta el billete y escribe las operaciones guardadas.
 */
export async function executeConfirmed(tenantId: string, user: Who, ticketId: string, opts: PlanOpts = {}): Promise<{ message: string; writeId: string | null }> {
  const now = opts.now ?? new Date();
  await ensureWriter(tenantId, user);
  const plan = await getPlan(tenantId, String(ticketId ?? ''));
  if (!plan || plan.status !== 'pendiente') throw new AdsWriteError('Ese plan ya no está pendiente (ya se usó, se anuló o caducó): vuelve a prepararlo.');
  if (plan.userId !== user.id) throw new AdsWriteError('Solo la persona que preparó el plan puede confirmarlo.');
  if (plan.expiresAt.getTime() <= now.getTime()) {
    await setPlanStatus(tenantId, plan.id, 'caducada');
    if(plan.kind==='ppc')throw new AdsWriteError('Han pasado 2 minutos. Vuelve a preparar el cambio para comprobar los datos actuales.');
    throw new AdsWriteError(['laboratorio','alta_lab','crear_prueba','retirar_prueba'].includes(plan.kind)?'Han pasado 60 segundos. Vuelve a comprobar la cuenta.':'Han pasado más de 10 minutos desde que preparaste el plan: vuelve a pulsar «Aplicar» para revisarlo otra vez.');
  }
  let fresh: Plan;
  try {
    fresh = await replan(tenantId, user, plan, opts);
  } catch (e) {
    await setPlanStatus(tenantId, plan.id, 'anulada');
    throw e;
  }
  if (fresh.kind !== plan.kind || fresh.accountId !== plan.accountId || fresh.customerId !== plan.customerId || opsHash(fresh.operations) !== plan.opsHash) {
    await setPlanStatus(tenantId, plan.id, 'anulada');
    throw new AdsWriteError('Algo ha cambiado en la cuenta desde que preparaste el plan: no se ha escrito nada. Vuelve a revisarlo.');
  }
  const ops = plan.operations as MutateOperation[];
  const ctx = fresh.ctx;
  if(plan.kind==='ppc')return applyPpc(tenantId,user,plan,fresh,ops);
  if(plan.kind==='crear_prueba'||plan.kind==='retirar_prueba'){
    const remove=plan.kind==='retirar_prueba';
    const copy=fresh.context.copy as FixtureCopy;
    const writeId=await ws.claimWrite({tenantId,accountId:ctx.acc.id,origin:plan.kind,lane:'ensayo',
      simulated:ctx.conn.mode==='sim',summary:fresh.summary,requests:[{service:'googleAds',operations:ops}],
      operations:ops.length,...fromConfirmation(plan,user),approval:process.env.ADS_TRIAL_OPERATOR==='codex'
        ?'ADS-65 · Codex por delegación expresa de Enric · solo recursos de ensayo en copia pausada'
        :'Ensayo confirmado por '+who(user)});
    if(!writeId)throw new AdsWriteError('Ensayo ya registrado. No se repite.');
    await linkPlanWrite(tenantId,plan.id,writeId);
    let response:Awaited<ReturnType<typeof confirmedMutate>>;
    try {response=await confirmedMutate(ctx,plan,ops,now);}
    catch(e){return failWrite(tenantId,writeId,e,'gestionar recursos del ensayo');}
    if(response.simulated){
      await ws.finishWrite(tenantId,writeId,{status:'simulada'});
      return {message:'Ensayo simulado.',writeId};
    }
    await ws.finishWrite(tenantId,writeId,{status:'incierta',responses:response.results});
    const names=await readFixtures(ctx,copy.campaign,copy.group,copy.fixture.tag);
    if(opsHash(names)!==opsHash(remove?[]:response.results.map(r=>r.resourceName)))
      throw new AdsWriteError('La relectura no coincide. No repitas el cambio.');
    await ws.finishWrite(tenantId,writeId,{status:'aplicada'});
    return {message:remove?'Retirada de los cuatro recursos verificada.':'Dos ubicaciones y dos palabras en pausa verificadas.',writeId};
  }
  if(plan.kind==='alta_lab'){
    const writeId=await ws.claimWrite({tenantId,accountId:ctx.acc.id,origin:'alta_lab',lane:'lab',
      simulated:ctx.conn.mode==='sim',summary:fresh.summary,requests:[{service:'googleAds',operations:ops}],
      operations:ops.length,...fromConfirmation(plan,user),approval:'Alta pausada confirmada por '+who(user)});
    if(!writeId) throw new AdsWriteError('Ya hay un alta de laboratorio. Comprueba el registro antes de continuar.');
    await linkPlanWrite(tenantId,plan.id,writeId);
    let response:Awaited<ReturnType<typeof confirmedMutate>>;
    try {response=await confirmedMutate(ctx,plan,ops,now);}
    catch(e){return failWrite(tenantId,writeId,e,'crear campaña pausada');}
    if(response.simulated){
      await ws.finishWrite(tenantId,writeId,{status:'simulada'});
      return {message:'Simulación de alta terminada.',writeId};
    }
    const [budget,campaign,group]=response.results.map(r=>r.resourceName);
    await ws.finishWrite(tenantId,writeId,{status:'incierta',resources:{budget,campaign,group},responses:response.results});
    const live=await runQuery(ctx.conn,ctx.acc.customerId,Q.campaigns(),{person:true});
    const ids=(fresh.context.before as {campaigns:{id:string}[]}).campaigns.map(c=>c.id);
    const query=SNAPSHOT_GAQL.adGroups([campaign.split('/').pop()!]);
    const groups=await runQuery(ctx.conn,ctx.acc.customerId,execq(query.key,query.gaql),{person:true});
    const budgets=await runQuery(ctx.conn,ctx.acc.customerId,Q.budgets(),{person:true});
    if(!trialReadback(ctx.acc.customerId,String(fresh.context.label),ids,{budget,campaign,group},live,groups,budgets))
      throw new AdsWriteError('Alta sin verificar. Revisa la campaña, el grupo y el presupuesto antes de continuar.');
    await ws.finishWrite(tenantId,writeId,{status:'aplicada'});
    return {message:'Campaña y grupo en pausa verificados. Comprueba en Google Ads el presupuesto independiente de 1 €/día.',writeId};
  }
  if (plan.kind === 'laboratorio') {
    const proof=await consumeWriteTicket(ctx.conn,plan.id,ctx.acc.customerId,ops);
    const result=await runMutate(ctx.conn,ctx.key,ctx.acc.customerId,ops,proof,
      {validateOnly:true,now,countUsage:usage(tenantId,now),budget:ctx.conn.dailyOpsBudget}).catch(async e=>{
        await ws.recordTrialResult(tenantId,plan.id,'sin_verificar').catch(()=>undefined);
        throw e;
      });
    if(!await ws.recordTrialResult(tenantId,plan.id,result.simulated?'simulada':'validada'))
      throw new AdsWriteError('No se pudo conservar el resultado de la validación. No se ha aplicado el plan.');
    return {message:result.simulated?'Simulación local terminada.':'Google Ads validó el plan sin aplicar cambios.',writeId:null};
  }
  if (plan.kind === 'negativas') return executeNegatives(tenantId, user, plan, ops, fresh, now);
  if (plan.kind === 'deshacer') return executeUndo(tenantId, user, plan, ops, fresh, now);
  if (plan.kind === 'pausar') return executePause(tenantId, user, plan, ops, ctx, now);
  return executeResume(tenantId, user, plan, ops, fresh, now);
}

const fromConfirmation = (plan: AdsWriteConfirmationRow, user: Who) => ({ confirmationId: plan.id, confirmedBy: user.id, requestedBy: user.id });

async function failWrite(tenantId: string, writeId: string, e: unknown, what: string): Promise<never> {
  const uncertain = e instanceof AdsApiError && e.code === 'red';
  await ws.finishWrite(tenantId, writeId, { status: uncertain ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
  if (!(e instanceof AdsApiError) && !(e instanceof AdsWriteError)) reportError({ source: 'ads', area: 'escritura', tenantId, message: `Google Ads: error interno al ${what}`, error: e, severity: 'error' });
  throw new AdsWriteError(uncertain ? 'No se sabe si Google la aplicó (se cortó la conexión). Compruébalo en la cuenta antes de repetir; queda «incierta» en el registro.' : `Google no la aceptó y no se ha cambiado nada: ${errMsg(e)}`);
}

async function executeNegatives(tenantId: string, user: Who, plan: AdsWriteConfirmationRow, ops: MutateOperation[], fresh: Plan, now: Date): Promise<{ message: string; writeId: string }> {
  const ctx = fresh.ctx;
  const c = fresh.context as { proposalIds: string[]; newCamps: { id: string; name: string }[]; critStart: number; campaigns: number; approvers: string };
  const n = c.proposalIds.length;
  const writeId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'negativas', lane: 'negativas', simulated: ctx.conn.mode === 'sim', summary: `${n} negativa${n === 1 ? '' : 's'} en ${c.campaigns} campaña${c.campaigns === 1 ? '' : 's'}`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], proposalIds: c.proposalIds, operations: ops.length, ...fromConfirmation(plan, user), approval: `Aprobadas en el lote por las personas ${c.approvers}; confirmadas por ${who(user)} (decisión 9 de Enric)`.slice(0, 300) });
  if (!writeId) throw new AdsWriteError('Ya hay una escritura de negativas en marcha en esta cuenta: espera un momento.');
  await linkPlanWrite(tenantId, plan.id, writeId);
  let res: Awaited<ReturnType<typeof confirmedMutate>>;
  try {
    res = await confirmedMutate(ctx, plan, ops, now);
  } catch (e) {
    return failWrite(tenantId, writeId, e, 'aplicar negativas');
  }
  const resources: Record<string, string> = {};
  c.proposalIds.forEach((id, i) => (resources[id] = res.results[c.critStart + i]?.resourceName ?? ''));
  for (const [i, nc] of c.newCamps.entries()) {
    const setRes = res.results[i * 2]?.resourceName ?? '';
    const linkRes = res.results[i * 2 + 1]?.resourceName ?? '';
    resources[`lista:${nc.id}`] = setRes;
    resources[`vinculo:${nc.id}`] = linkRes;
    await ws.insertToolList({ tenantId, accountId: ctx.acc.id, campaignNativeId: nc.id, name: nc.name, sharedSetResource: setRes, campaignLinkResource: linkRes, createdWriteId: writeId });
  }
  const undo = [{ service: 'googleAds', operations: c.proposalIds.map((id) => ({ sharedCriterionOperation: { remove: resources[id] } })) }];
  await ws.finishWrite(tenantId, writeId, { status: res.simulated ? 'simulada' : 'aplicada', responses: res.results, resources, undo });
  const mark = { appliedAt: now, appliedEvent: `herramienta:${writeId}`, appliedByEmail: `herramienta (${who(user)})`.slice(0, 255) };
  await ws.updateProposalsById(tenantId, c.proposalIds, mark);
  // Copias aprobadas en otro lote (si el lote se rehízo a la vez): mismas negativas, también aplicadas (E.11 I11).
  const found = await ws.proposalsWithBatch(tenantId, c.proposalIds);
  const keys = new Set(found.map((p) => proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId })));
  const twins = (await ws.approvedTwins(tenantId, ctx.acc.id)).filter((t) => keys.has(proposalKey({ text: t.text, matchType: t.matchType, campaignNativeId: t.campaignNativeId })));
  await ws.updateProposalsById(tenantId, twins.map((t) => t.id), mark);
  for (const b of new Set([...found, ...twins].map((p) => p.batchId))) await maybeCloseBatch(tenantId, b, now);
  // Modelo operativo §6.8: lo escrito queda «pendiente de verificar» para el piloto de Ads (nunca lanza). Las cuentas
  // simuladas no, para no llenar la cabina de pruebas.
  if (!res.simulated && !ctx.acc.simulated) {
    const termsHref = `/dashboard/ads/cuentas/${ctx.acc.id}/terminos`;
    await recordExecution({
      tenantId,
      sourceKey: 'ads.escritura',
      itemId: writeId,
      taskType: 'ads.negativas',
      title: `${n} negativa${n === 1 ? '' : 's'} en ${ctx.acc.name ?? formatCustomerId(ctx.acc.customerId)}`,
      clientName: ctx.acc.name ?? null,
      href: termsHref,
      checklist: [
        { text: 'En Google Ads, abre las listas «[Kijutech] Negativas» de las campañas y mira que estén las negativas' },
        { text: 'Repasa que ninguna corte algo que el cliente vende', href: termsHref },
        { text: 'Si hay que quitarlas: «Deshacer» en el registro de escrituras de Términos', href: termsHref }
      ],
      executedBy: user.id
    });
  }
  return { writeId, message: `${res.simulated ? 'SIMULADO: ' : ''}${n} negativa${n === 1 ? '' : 's'} aplicada${n === 1 ? '' : 's'} en ${formatCustomerId(ctx.acc.customerId)} (listas «[Kijutech] Negativas»). Puedes deshacerlo abajo.` };
}

async function executeUndo(tenantId: string, user: Who, plan: AdsWriteConfirmationRow, ops: MutateOperation[], fresh: Plan, now: Date): Promise<{ message: string; writeId: string | null }> {
  const ctx = fresh.ctx;
  const c = fresh.context as { writeId: string; remove: { id: string; res: string }[]; gone: number };
  const w = await ws.getWrite(tenantId, c.writeId);
  if (!w) throw new AdsWriteError('Esa aplicación no existe.');
  let undoId: string | null = null;
  if (ops.length) {
    undoId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'deshacer', lane: 'negativas', simulated: ctx.conn.mode === 'sim', summary: `Deshacer ${ops.length} negativa${ops.length === 1 ? '' : 's'}`, requests: [{ service: 'googleAds', operations: ops }], proposalIds: c.remove.map((x) => x.id), operations: ops.length, ...fromConfirmation(plan, user), approval: `Deshacer confirmado por ${who(user)}`.slice(0, 300), undoOf: w.id });
    if (!undoId) throw new AdsWriteError('Ya hay una escritura de negativas en marcha en esta cuenta: espera un momento.');
    await linkPlanWrite(tenantId, plan.id, undoId);
    try {
      const r = await confirmedMutate(ctx, plan, ops, now);
      await ws.finishWrite(tenantId, undoId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: Object.fromEntries(c.remove.map((x) => [x.id, x.res])) });
    } catch (e) {
      await ws.finishWrite(tenantId, undoId, { status: e instanceof AdsApiError && e.code === 'red' ? 'incierta' : 'fallida', error: errMsg(e).slice(0, 1000) });
      throw new AdsWriteError(`No se pudo deshacer: ${errMsg(e)}`);
    }
  } else {
    // Nada que quitar: no se escribe en Google Ads (el plan se da por usado).
    await setPlanStatus(tenantId, plan.id, 'anulada');
  }
  await ws.finishWrite(tenantId, w.id, { undoneAt: now, undoneBy: user.id, finishedAt: w.finishedAt ?? now });
  const twins = await ws.proposalsAppliedBy(tenantId, w.accountId, `herramienta:${w.id}`);
  await ws.updateProposalsById(tenantId, [...new Set([...w.proposalIds, ...twins])], { appliedAt: null, appliedEvent: null, appliedByEmail: null, decision: 'excluida', decidedBy: user.id, decidedAt: now, decisionReason: `deshecha en Google Ads por ${who(user)}`.slice(0, 300) });
  return { writeId: undoId, message: `${ctx.conn.mode === 'sim' ? 'SIMULADO: ' : ''}${ops.length} negativa${ops.length === 1 ? '' : 's'} quitada${ops.length === 1 ? '' : 's'}${c.gone ? `; ${c.gone} ya no estaba${c.gone === 1 ? '' : 'n'} (alguien la${c.gone === 1 ? '' : 's'} quitó antes)` : ''}. No se volverán a proponer en 90 días.` };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function notify(tenantId: string, sim: boolean, key: string, html: string): Promise<void> {
  if (sim) return;
  await telegramOutbound()?.notifyOwner(tenantId, key.slice(0, 200), html).catch(() => undefined);
}

async function executePause(tenantId: string, user: Who, plan: AdsWriteConfirmationRow, ops: MutateOperation[], ctx: Ctx, now: Date): Promise<{ message: string; writeId: string }> {
  const prop = await ws.getPauseProposal(tenantId, String((plan.context as { proposalId?: string }).proposalId ?? ''));
  if (!prop || prop.status !== 'abierta') throw new AdsWriteError('Esa propuesta de pausa ya no está abierta.');
  // Revisor: antes de dejar rastro, el plan tiene que seguir pendiente (dos confirmaciones a la vez: la segunda para aquí).
  if ((await getPlan(tenantId, plan.id))?.status !== 'pendiente') throw new AdsWriteError('Ese plan ya no está pendiente (ya se usó, se anuló o caducó): vuelve a prepararlo.');
  // Primero el rastro (si el proceso muere tras pausar, la reanudación la encuentra), después la escritura.
  const pauseId = await ws.insertPause({ tenantId, accountId: ctx.acc.id, campaignNativeId: prop.campaignNativeId, campaignName: prop.campaignName, landingIds: prop.landingIds, urls: prop.urls, evidence: prop.evidence, status: 'activa', pausedAt: now });
  if (!pauseId) throw new AdsWriteError('Esa campaña ya figura como pausada por la herramienta.');
  const writeId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'pausa_emergencia', lane: 'pausa', simulated: ctx.conn.mode === 'sim', summary: `Pausa de emergencia: «${prop.campaignName ?? prop.campaignNativeId}» (página caída)`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], operations: 1, ...fromConfirmation(plan, user), approval: `Propuesta de la herramienta confirmada por ${who(user)} (decisión 10a, solo con confirmación)`.slice(0, 300) });
  if (!writeId) {
    await ws.updatePause(tenantId, pauseId, { status: 'no_reanudada', closedReason: 'otra escritura de pausa en marcha en la cuenta: no se pausó' });
    throw new AdsWriteError('Ya hay una escritura de pausa en marcha en esta cuenta: espera un momento.');
  }
  await linkPlanWrite(tenantId, plan.id, writeId);
  let r: Awaited<ReturnType<typeof confirmedMutate>>;
  try {
    r = await confirmedMutate(ctx, plan, ops, now, true);
  } catch (e) {
    const uncertain = e instanceof AdsApiError && e.code === 'red';
    if (!uncertain) await ws.updatePause(tenantId, pauseId, { status: 'no_reanudada', closedReason: `no se pudo pausar: ${errMsg(e)}`.slice(0, 300) });
    else await ws.updatePause(tenantId, pauseId, { pauseWriteId: writeId });
    return failWrite(tenantId, writeId, e, 'pausar');
  }
  const res = `customers/${ctx.acc.customerId}/campaigns/${prop.campaignNativeId}`;
  try {
    await ws.finishWrite(tenantId, writeId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: { campana: res }, undo: [{ service: 'googleAds', operations: [{ campaignOperation: { update: { resourceName: res, status: 'ENABLED' }, updateMask: 'status' } }] }] });
    await ws.updatePause(tenantId, pauseId, { pauseWriteId: writeId });
    await ws.closePauseProposal(tenantId, prop.id, { status: 'confirmada', decidedBy: user.id, writeId, emergencyPauseId: pauseId, closedReason: `pausada por ${who(user)}` }, now);
  } catch (e) {
    reportError({ source: 'ads', area: 'escritura', tenantId, message: 'Google Ads: la campaña se pausó pero no se pudo guardar el registro', error: e, severity: 'error' });
  }
  await notify(tenantId, ctx.conn.mode === 'sim', `ads:pausa:${pauseId}`, `<b>Google Ads · campaña PAUSADA por página caída</b>\n${esc(ctx.acc.name ?? '')}: «${esc(prop.campaignName ?? prop.campaignNativeId)}», confirmada por ${esc(who(user))}. Cuando la página vuelva, la herramienta propondrá reanudarla.\n<a href="${esc(panelLink())}">Ver en el panel</a>`);
  return { writeId, message: `${r.simulated ? 'SIMULADO: ' : ''}«${prop.campaignName ?? prop.campaignNativeId}» pausada. Cuando la página vuelva, aquí aparecerá la propuesta de reanudarla.` };
}

async function executeResume(tenantId: string, user: Who, plan: AdsWriteConfirmationRow, ops: MutateOperation[], fresh: Plan, now: Date): Promise<{ message: string; writeId: string }> {
  const ctx = fresh.ctx;
  const c = fresh.context as { pauseId: string; proposalId: string | null };
  const p = (await ws.pausesOf(tenantId, { status: ['activa'] })).find((x) => x.id === c.pauseId);
  if (!p) throw new AdsWriteError('Esa pausa ya no está activa.');
  const writeId = await ws.claimWrite({ tenantId, accountId: ctx.acc.id, origin: 'reanudar', lane: 'pausa', simulated: ctx.conn.mode === 'sim', summary: `Reanudar «${p.campaignName ?? p.campaignNativeId}» (pausada por la herramienta)`.slice(0, 300), requests: [{ service: 'googleAds', operations: ops }], operations: 1, ...fromConfirmation(plan, user), approval: `Reanudación confirmada por ${who(user)}`.slice(0, 300) });
  if (!writeId) throw new AdsWriteError('Ya hay una escritura de pausa en marcha en esta cuenta.');
  await linkPlanWrite(tenantId, plan.id, writeId);
  let r: Awaited<ReturnType<typeof confirmedMutate>>;
  try {
    r = await confirmedMutate(ctx, plan, ops, now, true);
  } catch (e) {
    return failWrite(tenantId, writeId, e, 'reanudar');
  }
  const res = `customers/${ctx.acc.customerId}/campaigns/${p.campaignNativeId}`;
  await ws.finishWrite(tenantId, writeId, { status: r.simulated ? 'simulada' : 'aplicada', responses: r.results, resources: { campana: res } });
  await ws.updatePause(tenantId, p.id, { status: 'reanudada', resumedAt: now, resumeWriteId: writeId, closedReason: `reanudada por ${who(user)}`.slice(0, 300) });
  for (const x of (await ws.proposalsOfPause(tenantId, p.id)).filter((x) => x.kind === 'reanudar' && x.status === 'abierta')) await ws.closePauseProposal(tenantId, x.id, { status: 'confirmada', decidedBy: user.id, writeId, closedReason: `reanudada por ${who(user)}` }, now);
  await notify(tenantId, ctx.conn.mode === 'sim', `ads:pausa-reanudada:${p.id}`, `<b>Google Ads · campaña reanudada</b>\n${esc(ctx.acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}», confirmada por ${esc(who(user))}.`);
  return { writeId, message: `${r.simulated ? 'SIMULADO: ' : ''}«${p.campaignName ?? p.campaignNativeId}» reanudada.` };
}

// --- Vistas (sin secretos) ------------------------------------------------------------------------------------------------

export type WriteLogItem = { ppcLines?:string[]; id: string; accountId: string; origin: string; status: string; simulated: boolean; summary: string; approval: string; error: string | null; requestedBy: string | null; createdAt: string; undoneAt: string | null; proposalIds: string[]; canUndo: boolean };
const item = (w: ws.WriteLogView): WriteLogItem => ({ ppcLines:w.ppcLines,id: w.id, accountId: w.accountId, origin: w.origin, status: w.status, simulated: w.simulated, summary: w.summary, approval: w.approval, error: w.error, requestedBy: w.requestedByName, createdAt: w.createdAt.toISOString(), undoneAt: w.undoneAt?.toISOString() ?? null, proposalIds: w.proposalIds, canUndo: w.origin === 'negativas' && (w.status === 'aplicada' || w.status === 'simulada') && !w.undoneAt });

export type AccountWriteView = { enabled: boolean; settings: { maxNegativesPerClick: number }; canWrite: boolean; reason: string | null; writes: WriteLogItem[] };

/** Lo que ve la pantalla del lote: si se puede aplicar (y por qué no) y las aplicaciones de la herramienta. */
export async function accountWriteView(tenantId: string, accountId: string, userId: number): Promise<AccountWriteView> {
  const s = await ws.getWriteSettings(tenantId);
  const sw = (await ws.writeAccounts(tenantId)).get(accountId);
  const reason = !s?.writesEnabled ? 'las escrituras están apagadas (Ajustes → Escrituras)' : !s.negativesEnabled ? '«negativas con un clic» está apagado' : !sw?.enabled ? 'las escrituras están apagadas en esta cuenta' : !s.writerUserIds.includes(userId) ? 'no estás en la lista de personas que pueden escribir en Google Ads' : null;
  return { enabled: Boolean(sw?.enabled), settings: { maxNegativesPerClick: s?.maxNegativesPerClick ?? 100 }, canWrite: reason === null, reason, writes: (await ws.listWrites(tenantId, { accountId, limit: 20 })).filter((w) => w.origin === 'negativas' || w.origin === 'deshacer').map(item) };
}

export type PauseProposalItem = { id: string; kind: 'pausar' | 'reanudar'; accountName: string; campaign: string; urls: string[]; reason: string; createdAt: string; legacy: boolean };
export type WritesAdminView = {
  trialResult?:Awaited<ReturnType<typeof ws.lastTrialValidation>>;
  trialCreated?:boolean;
  fixtureAction?:FixtureAction;
  pausedAdsId?:string;
  trialAccountId?:string;
  settings: PublicWriteSettings;
  connectionKind: 'oauth' | 'service_account' | 'sim' | 'none';
  writerEmail: string | null;
  canWrite: boolean;
  accounts: { id: string; name: string; customerIdLabel: string; simulated: boolean; enabled: boolean; ppcEnabled?:boolean; clientNotifiedOn: string | null }[];
  proposals: PauseProposalItem[];
  pauses: { id: string; accountName: string; campaign: string; status: string; pausedAt: string; urls: string[]; reason: string | null }[];
  writes: WriteLogItem[];
  users: { id: number; name: string }[];
};

export async function writesAdminView(tenantId: string, userId?: number): Promise<WritesAdminView> {
  const users = await ws.tenantPeople(tenantId);
  const s = await ws.getWriteSettings(tenantId);
  const readRow = await store.getSettingsRow(tenantId);
  const sim = readRow?.authMode === 'sim';
  const oauth = readRow?.connectionKind === 'oauth' && Boolean(readRow.oauthEmail);
  const sw = await ws.writeAccounts(tenantId);
  const accs = (await store.listAccounts(tenantId, { trackedOnly: true })).filter((a) => a.simulated === sim);
  const allAccs = await store.listAccounts(tenantId, { simulated: sim });
  const names = new Map(allAccs.map((a) => [a.id, a.name ?? formatCustomerId(a.customerId)]));
  const trial=process.env.BASE_URL==='http://127.0.0.1:3217' && process.env.ADS_TRIAL_TENANT===tenantId &&
    s?.writesEnabled && userId && s.writerUserIds.includes(userId)
    ? accs.find(a=>sw.get(a.id)?.enabled && trialTarget({trial:process.env.ADS_TRIAL_CUSTOMER,analysis:process.env.ADS_ANALYSIS_CUSTOMER},a.customerId))
    : undefined;
  const fixtures=trial?await ws.fixtureLog(tenantId,trial.id):[];
  return {
    pausedAdsId:process.env.ADS_TRIAL_TENANT===tenantId&&s?.writesEnabled&&userId&&s.writerUserIds.includes(userId)
      ?accs.find(a=>!a.simulated&&sw.get(a.id)?.enabled&&adCheckScope(a.customerId))?.id:undefined,
    trialAccountId:trial?.id,
    fixtureAction:!trial?undefined:!fixtures.length?'crear_prueba':
      fixtures.length===1&&fixtures[0].origin==='crear_prueba'&&fixtures[0].responses.length===4?'retirar_prueba':undefined,
    trialResult:trial ? await ws.lastTrialValidation(tenantId,trial.id) : null,
    trialCreated:trial ? Boolean(await ws.trialReceipt(tenantId,trial.id)) : false,
    settings: publicWriteSettings(s),
    connectionKind: sim ? 'sim' : oauth ? 'oauth' : readRow?.credentialsEncrypted ? 'service_account' : 'none',
    writerEmail: sim ? null : oauth ? (readRow?.oauthEmail ?? null) : (s?.writeCredentialsEmail ?? null),
    canWrite: userId !== undefined && Boolean(s?.writerUserIds.includes(userId)),
    accounts: accs.map((a) => ({ id: a.id, name: a.name ?? formatCustomerId(a.customerId), customerIdLabel: formatCustomerId(a.customerId), simulated: a.simulated, enabled: Boolean(sw.get(a.id)?.enabled), ppcEnabled:Boolean(sw.get(a.id)?.ppcEnabled), clientNotifiedOn: sw.get(a.id)?.clientNotifiedOn ?? null })),
    proposals: (await ws.openPauseProposals(tenantId))
      .filter((p) => names.has(p.accountId))
      .map((p) => ({ id: p.id, kind: p.kind as 'pausar' | 'reanudar', accountName: names.get(p.accountId) ?? '', campaign: p.campaignName ?? p.campaignNativeId, urls: p.urls, reason: p.reason, createdAt: p.createdAt.toISOString(), legacy: p.kind === 'reanudar' && /versión anterior/.test(p.reason) })),
    pauses: (await ws.pausesOf(tenantId, { since: new Date(Date.now() - 30 * 86_400_000) })).filter((p) => names.has(p.accountId)).slice(0, 30).map((p) => ({ id: p.id, accountName: names.get(p.accountId) ?? '', campaign: p.campaignName ?? p.campaignNativeId, status: p.status, pausedAt: p.pausedAt.toISOString(), urls: p.urls, reason: p.closedReason })),
    writes: (await ws.listWrites(tenantId, { limit: 30 })).map(item),
    users
  };
}

async function ppcAccess(tenantId:string,accountId:string,requireEnabled:boolean){
  if(process.env.ADS_TRIAL_TENANT===tenantId)throw new AdsWriteError('El laboratorio no admite cambios en campañas originales.');
  const ctx=await writeContext(tenantId,accountId,null);
  if(!ctx.acc.tracked||ctx.acc.simulated||ctx.conn.mode==='sim')throw new AdsWriteError('Selecciona una cuenta real seguida. Para practicar usa el simulador.');
  const permission=(await ws.writeAccounts(tenantId)).get(accountId);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
  if(!permission?.enabled||!trialDate(permission.clientNotifiedOn,today))throw new AdsWriteError('Falta el aviso al cliente o la fecha no es válida.');
  if(requireEnabled&&!permission.ppcEnabled)throw new AdsWriteError('Pide al superadministrador que habilite Optimización para esta cuenta en Ajustes de Ads.');
  return ctx;
}
export async function setPpcEnabled(tenantId:string,user:Who,accountId:string,enabled:boolean){
  if(enabled)await ppcAccess(tenantId,accountId,false);
  if(!await ws.setPpcPermission(tenantId,accountId,enabled,user.id))throw new AdsWriteError('Revisa el permiso de escritura de esta cuenta.');
}
export async function loadPpc(tenantId:string,user:Who,accountId:string,campaignId?:string,op=0){
  await ensureWriter(tenantId,user);
  const ctx=await ppcAccess(tenantId,accountId,true);
  if(await ws.uncertainPpc(tenantId,accountId))throw new AdsWriteError('Hay un cambio pendiente de verificación. Pide al superadministrador que revise esta cuenta en Ajustes de Ads → Avanzado → Registro de escrituras.');
  const inventory=await readPpc(ctx.conn,ctx.acc.customerId,campaignId,op);
  inventory.campaigns=inventory.campaigns.filter(c=>!protectedCampaign(c));
  if(campaignId&&!inventory.campaigns.length)throw new AdsWriteError('Esta campaña está protegida.');
  return {ctx,inventory};
}
export async function planPpc(tenantId:string,user:Who,accountId:string,raw:unknown):Promise<Plan>{
  const parsed=ppcInput.safeParse(raw);
  if(!parsed.success)throw new AdsWriteError('Revisa la operación, el recurso y el motivo del cambio.');
  const input=parsed.data;
  if(!input.reviewed)throw new AdsWriteError('Antes de continuar, comprueba los requisitos de la operación.');
  if([18,32,59,60].includes(input.op)){
    const {roleAllows,getTenantRoleNames}=await import('@/lib/auth/permissions');
    if(!roleAllows(await getTenantRoleNames(user.id),'users'))throw new AdsWriteError('Este cambio requiere confirmación del superadministrador.');
  }
  const {ctx,inventory}=await loadPpc(tenantId,user,accountId,input.campaignId,input.op);
  const {customerId}=ctx.acc;
  const constant=input.op===30?input.appCategoryId:input.geoId;
  const resolved=[9,10,30].includes(input.op)&&constant?await resolvePpcName(ctx.conn,customerId,input.op,constant):'';
  if([12,13,14,15,16,18].includes(input.op)&&!ctx.settings.negativesEnabled)throw new AdsWriteError('Las negativas están desactivadas en Ajustes.');
  let draft;
  try{draft=buildPpc(customerId,input,inventory,resolved);}
  catch(e){throw new AdsWriteError(e instanceof Error?e.message:'No se pudo preparar el cambio.');}
  if(input.op===15){
    // buildPpc ya ha restringido la entrada a palabras, números y espacios.
    const term=input.term!.trim().toLowerCase().replace(/\s+/g,' ');
    if(!/^[a-z0-9áéíóúüñç ]+$/.test(term))throw new AdsWriteError('Término inválido.');
    const rows=await runQuery(ctx.conn,customerId,execq('exec_snapshot_criteria',
      `SELECT search_term_view.search_term,metrics.clicks,metrics.conversions FROM search_term_view WHERE campaign.id = ${input.campaignId} AND segments.date DURING LAST_30_DAYS AND search_term_view.search_term = '${term}' LIMIT 5001`),{person:true});
    if(!rows.length||rows.length>5000||rows.some(row=>Number((row.metrics as {conversions?:number})?.conversions)!==0)||
      !rows.some(row=>Number((row.metrics as {clicks?:string})?.clicks)>0))
      throw new AdsWriteError('Se necesitan clics comprobados y cero conversiones del término en los últimos 30 días.');
  }
  if([50,57,58].includes(input.op)){
    const landing=await safeFetcher(input.url!);
    if(landing.error||landing.status!==200||!landing.contentType?.includes('text/html'))throw new AdsWriteError('La nueva página debe responder directamente con HTML y estado 200.');
  }
  return {kind:'ppc',ctx,accountId,customerId,inventory,operations:draft.operations,
    summary:draft.summary,lines:[ctx.acc.name??customerId,...draft.lines],
    context:{input,inventoryHash:opsHash(inventory),resolved}};
}

async function applyPpc(tenantId:string,user:Who,plan:AdsWriteConfirmationRow,fresh:Plan,ops:MutateOperation[]){
  const {ctx,inventory}=fresh;
  if(!inventory)throw new AdsWriteError('Falta el inventario verificado.');
  const input=ppcInput.parse(plan.context.input);
  const writeId=await ws.claimWrite({tenantId,accountId:ctx.acc.id,origin:'ppc',lane:'ppc',simulated:false,
    summary:fresh.summary.slice(0,300),requests:[{service:'googleAds',operations:ops}],operations:ops.length,
    ...fromConfirmation(plan,user),approval:('Confirmado por '+who(user)+' · '+input.reason).slice(0,300)});
  if(!writeId)throw new AdsWriteError('Ya se está procesando un cambio o ya usaste esta confirmación.');
  let sent=false,accepted=false;
  try{
    await linkPlanWrite(tenantId,plan.id,writeId);
    const proof=await consumeWriteTicket(ctx.conn,plan.id,ctx.acc.customerId,ops,inventory);
    // readPpc hace hasta nueve consultas por campaña. Antes de validar se necesita
    // otra lectura del plan, una posible consulta adicional y las dos mutaciones.
    const readback=[4,23,31,32,33,34,35,36,37,38,39,42,43,44,50,51,52,53,58,59,60,61,65].includes(input.op)?13:9;
    const extra=[9,10,15,30].includes(input.op)?1:0;
    const charge=(budget:number,margin:number)=>async(n:number)=>{
      const used=await ws.admitPpcUsage(tenantId,pacificDay(new Date()),n,classCap(budget,'diaria')-margin);
      if(used===null)throw new AdsApiError('cupo_propio','Falta cupo para aplicar y comprobar el cambio. Espera al reinicio del cupo y prepara una propuesta nueva.');
      return used;
    };
    const budget=ctx.conn.dailyOpsBudget;
    const base={countUsage:charge(budget,2*readback+extra+ops.length),budget};
    await runMutate(ctx.conn,ctx.key,ctx.acc.customerId,ops,proof,{...base,validateOnly:true});
    const latest=await replan(tenantId,user,plan,{});
    if(opsHash(latest.operations)!==plan.opsHash||latest.customerId!==plan.customerId||plan.expiresAt.getTime()<=Date.now())
      throw new AdsWriteError('La propuesta ha cambiado o ha caducado. Vuelve a revisarla.');
    const currentBudget=Math.min(budget,latest.ctx.conn.dailyOpsBudget);
    sent=true;
    const result=await runMutate(latest.ctx.conn,latest.ctx.key,plan.customerId,ops,proof,{
      budget:currentBudget,countUsage:charge(currentBudget,readback),validateOnly:false});
    accepted=true;
    if(result.simulated)throw new Error('Respuesta simulada inesperada');
    await ws.finishWrite(tenantId,writeId,{status:'enviando',responses:result.results});
    const after=await readPpc(latest.ctx.conn,plan.customerId,input.campaignId,input.op);
    if(!verifiedPpc(input,inventory,after,ops,result.results.map(r=>r.resourceName)))throw new Error('La relectura no coincide con el recibo.');
    await ws.finishWrite(tenantId,writeId,{status:'aplicada'});
    if([32,59,60].includes(input.op))return {writeId,message:'Cambio verificado en toda la cuenta '+plan.customerId+'. Revisa la configuración de Google Ads.'};
    return {writeId,message:'Cambio verificado en Google Ads. Comprueba el resultado en la campaña '+inventory.campaigns[0].name+'.'};
  }catch(e){
    if(!sent||(!accepted&&e instanceof AdsApiError&&!['red','desconocido'].includes(e.code))){
      await ws.finishWrite(tenantId,writeId,{status:'fallida',error:errMsg(e).slice(0,1000)});
      throw new AdsWriteError('No se aplicó ningún cambio. '+(e instanceof AdsApiError||e instanceof AdsWriteError?e.message:'Revisa la propuesta.'));
    }
    await ws.finishWrite(tenantId,writeId,{status:'incierta',error:errMsg(e).slice(0,1000)});
    throw new AdsWriteError('Resultado sin verificar. No repitas el cambio. Pide al superadministrador que compruebe '+fresh.summary+' en Google Ads y en Ajustes → Avanzado → Registro de escrituras.');
  }
}
