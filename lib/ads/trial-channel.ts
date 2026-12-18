import { adCheckScope,exactAdChecks } from '@/lib/ads/paused-ad-check';
import { isDeepStrictEqual } from 'node:util';
import { pausedPlan } from '@/lib/ads/execution/trial-plan';
import { trialChecks } from '@/lib/ads/execution/trial-checks';
import { deviceChecks } from '@/lib/ads/execution/trial-devices';
import { exclusionCheck } from '@/lib/ads/execution/trial-exclusions';
import { coverageChecks } from '@/lib/ads/execution/trial-coverage';
import { fixtureOps } from '@/lib/ads/execution/trial-fixtures';
import { fixtureChecks } from '@/lib/ads/execution/trial-fixture-checks';

export function fixtureKind(customer:string,ops:unknown){
  try{
    if(!Array.isArray(ops)||ops.length!==4)return null;
    const remove=typeof ops[0].campaignCriterionOperation.remove==='string';
    const c=ops[0].campaignCriterionOperation,g=ops[2].adGroupCriterionOperation;
    const campaign=remove?c.remove.split('/').pop().split('~')[0]:c.create.campaign.split('/').pop();
    const group=remove?g.remove.split('/').pop().split('~')[0]:g.create.adGroup.split('/').pop();
    const tag=remove?'000000000000':g.create.keyword.text.split(' ')[2];
    const names=remove?ops.map((o,i)=>(i<2?o.campaignCriterionOperation:o.adGroupCriterionOperation).remove):undefined;
    if(!isDeepStrictEqual(ops,fixtureOps(customer,campaign,group,tag,names)))return null;
    return remove?'retirar_prueba':'crear_prueba';
  }catch{return null;}
}

export function exactTrialChecks(customer:string, operations:unknown):boolean {
  try {
    if(exactAdChecks(customer,operations))return true;
    if(!Array.isArray(operations))return false;
    if(operations.length===1){
      const create=operations[0].campaignCriterionOperation.create;
      return isDeepStrictEqual(operations,exclusionCheck(customer,create.campaign.split('/').pop(),create.placement?'placement':'apps'));
    }
    if(operations.length===5){
      const names=[operations[0].campaignCriterionOperation.remove,operations[1].campaignCriterionOperation.update.resourceName,
        operations[2].adGroupCriterionOperation.update.resourceName,operations[4].adGroupCriterionOperation.update.resourceName];
      const campaign=names[0].split('/').pop().split('~')[0],group=names[2].split('/').pop().split('~')[0];
      const tag=operations[3].adGroupCriterionOperation.create.keyword.text.split(' ')[2];
      return isDeepStrictEqual(operations,fixtureChecks(customer,campaign,group,tag,names));
    }
    if(operations.length===3){
      const refs=operations.map(op=>op.campaignCriterionOperation.update.resourceName.split('/').pop().split('~'));
      return isDeepStrictEqual(operations,deviceChecks(customer,refs[0][0],refs.map(r=>r[1])));
    }
    if(operations.length===21){
      const campaign=operations[0].campaignCriterionOperation.create.campaign.split('/').pop();
      const group=operations[20].adGroupOperation.update.resourceName.split('/').pop();
      return isDeepStrictEqual(operations,coverageChecks(customer,campaign,group));
    }
    if(operations.length!==13)return false;
    const campaign=operations[0]?.campaignCriterionOperation?.create?.campaign.split('/').pop();
    const group=operations[10]?.adGroupCriterionOperation?.create?.adGroup.split('/').pop();
    return isDeepStrictEqual(operations,trialChecks(customer,campaign,group));
  } catch {return false;}
}

const plain = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

function jsonSafe(v: unknown, seen = new Set<object>(), depth = 0): boolean {
  if (depth > 32) return false;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v !== 'object' || seen.has(v)) return false;
  if (!Array.isArray(v) && !plain(v)) return false;
  if (Object.getOwnPropertySymbols(v).length) return false;
  seen.add(v);
  const names = Object.getOwnPropertyNames(v).filter(k => !(Array.isArray(v) && k === 'length'));
  if (Array.isArray(v) && names.length !== v.length) return false;
  for (const k of names) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !('value' in d) || !d.enumerable || !jsonSafe(d.value, seen, depth + 1)) return false;
  }
  seen.delete(v);
  return true;
}

const exactKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.getOwnPropertyNames(o).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(o, k));

export function trialReceipt(customer:string, body:unknown) {
  if(!/^[0-9]{10}$/.test(customer)||!plain(body)||!jsonSafe(body)||!exactKeys(body,['mutateOperationResponses']))return null;
  const rows=body.mutateOperationResponses;
  if(!Array.isArray(rows)||rows.length!==3)return null;
  const ids:string[]=[];
  for(const [i,key] of ['campaignBudget','campaign','adGroup'].entries()){
    const row=rows[i], field=key+'Result';
    if(!plain(row)||!exactKeys(row,[field])) return null;
    const result=row[field];
    if(!plain(result)||!exactKeys(result,['resourceName'])||typeof result.resourceName!=='string')return null;
    const id=result.resourceName.split('/').pop();
    if(!id||!/^[1-9]\d{0,18}$/.test(id)||result.resourceName!=='customers/'+customer+'/'+key+'s/'+id)return null;
    ids.push(id);
  }
  return {budget:ids[0],campaign:ids[1],group:ids[2]};
}

export function checkTrialBatch(customer: string, operations: unknown, config: { trial?: string; analysis?: string }, context: unknown, now: number): string | null {
  try {
    if (typeof customer !== 'string' || !Number.isFinite(now)) return 'Entrada inválida';
    if (!plain(config) || typeof config.trial !== 'string' || typeof config.analysis !== 'string') return 'Configuración incompleta';
    if (config.trial === config.analysis) return 'Cuenta de prueba y de análisis iguales';
    if(customer===config.analysis && exactAdChecks(customer,operations)){
      const s=adCheckScope(customer);
      if(!s||!plain(context)||!plain(context.before)||context.label!=='paused-ads'||context.currency!=='EUR'||
         context.before.customer!==customer||!isDeepStrictEqual(context.enabled,s.enabled)||
         !Array.isArray(context.before.campaigns)||!context.before.campaigns.some(c=>plain(c)&&c.id===s.campaign&&c.status==='PAUSED')||
         typeof context.before.checkedAt!=='number'||!Number.isFinite(context.before.checkedAt)||
         now<context.before.checkedAt||now-context.before.checkedAt>60000)return 'Inventario caducado o no válido';
      return null;
    }
    if (customer !== config.trial) return 'Cliente distinto de la cuenta de prueba';
    if (!jsonSafe(operations) || !Array.isArray(operations) || !jsonSafe(context)) return 'Datos no JSON';
    if (!plain(context)) return 'Contexto inválido';
    const checks=Object.hasOwn(context,'copy');
    if(!exactKeys(context,checks?['before','label','currency','copy']:['before','label','currency']))return 'Contexto inválido';
    const { before, label, currency } = context;
    if (currency !== 'EUR' || typeof label !== 'string') return 'Contexto inválido';
    if (!plain(before) || !exactKeys(before, ['customer', 'campaigns', 'checkedAt']) || before.customer !== customer) return 'Estado previo de otra cuenta';
    const plan = pausedPlan({ trial: config.trial, analysis: config.analysis }, before as Parameters<typeof pausedPlan>[1], label, now);
    const expected = plan?.mutateOperations;
    if (!Array.isArray(expected)) return 'Plan no reproducible';
    if(checks){
      const copy=context.copy;
      if(!plain(copy))return 'Copia no verificable';
      const devices=Object.hasOwn(copy,'devices');
      const coverage=copy.coverage===true;
      const fixture=Object.hasOwn(copy,'fixture');
      const keys=['campaign','group','writeId'];
      const exclusion=copy.exclusion;
      if(exclusion==='placement'||exclusion==='apps')keys.push('exclusion');
      if(fixture)keys.push('fixture');
      if(devices)keys.push('devices');
      if(coverage)keys.push('coverage');
      if((coverage&&!devices)||!exactKeys(copy,keys)||
         typeof copy.writeId!=='string'||!/^[a-f0-9-]{36}$/i.test(copy.writeId)||
         typeof copy.campaign!=='string'||typeof copy.group!=='string'||
         !Array.isArray(before.campaigns)||!before.campaigns.some(c=>c.id===copy.campaign))
        return 'Copia no verificable';
      if(exclusion==='placement'||exclusion==='apps'){
        if(devices||coverage||fixture)return 'Lotes incompatibles';
        return isDeepStrictEqual(operations,exclusionCheck(customer,copy.campaign,exclusion))?null:'Exclusión distinta';
      }
      if(fixture){
        const f=copy.fixture;
        if(devices||coverage||!plain(f)||!exactKeys(f,['tag','names'])||typeof f.tag!=='string'||
          f.tag!==label.slice(-12)||!Array.isArray(f.names)||![0,4].includes(f.names.length))return 'Ensayo inválido';
        const expected=operations.length===5?fixtureChecks(customer,copy.campaign,copy.group,f.tag,f.names):
          fixtureOps(customer,copy.campaign,copy.group,f.tag,f.names.length?f.names:undefined);
        return isDeepStrictEqual(operations,expected)?null:'Recursos de ensayo distintos';
      }
      let batch=devices?deviceChecks(customer,copy.campaign,copy.devices as string[]):trialChecks(customer,copy.campaign,copy.group);
      if(coverage)batch=coverageChecks(customer,copy.campaign,copy.group);
      return isDeepStrictEqual(operations,batch)?null:'Pruebas distintas del plan';
    }
    return isDeepStrictEqual(operations, expected) ? null : 'Operaciones distintas del plan';
  } catch {
    return 'Comprobación fallida';
  }
}
