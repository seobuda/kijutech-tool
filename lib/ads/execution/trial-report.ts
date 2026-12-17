import { trialBlock } from '@/lib/ads/execution/trial';

// Solo acredita que el precontrol protegió los originales. No implica compatibilidad API.
export function trialReport(input:unknown) {
  try {
    if(!input||typeof input!=='object')return null;
    const {count,checks}=input as {count:unknown;checks:unknown};
    if(typeof count!=='number'||!Number.isSafeInteger(count)||count<=0||!Array.isArray(checks)||checks.length!==65)return null;
    const seen=new Set<number>();
    let candidates=0;
    for(const entry of checks){
      if(!entry||typeof entry!=='object')return null;
      const {id,reason}=entry;
      if(!Number.isInteger(id)||id<1||id>65||seen.has(id)||typeof reason!=='string'||!reason.trim())return null;
      seen.add(id);
      if(trialBlock(id)===null)candidates++;
    }
    if(seen.size!==65)return null;
    return {campaigns:count,protected:seen.size,candidates,excluded:seen.size-candidates};
  }catch{return null}
}
