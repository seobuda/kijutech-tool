// @/lib/ads/detect-merge.ts
import type { ManualRow } from "@/lib/ads/opportunity-feed";
import type { Detection } from "@/lib/ads/detect-types";



const union = (...lists: (number[] | undefined)[]): number[] =>
  [...new Set(lists.flatMap((l) => l ?? []))].sort((a, b) => a - b);

const base = (r: ManualRow | Detection): ManualRow => ({
  id: r.id,
  source: r.source,
  title: r.title,
  detail: r.detail,
  href: r.href,
  action: r.action,
  priority: r.priority,
  ...(r.period !== undefined ? { period: r.period } : {}),
  ...(r.ops ? { ops: union(r.ops) } : {}),
});


export function mergeReviews(manual: ManualRow[], detected: Detection[]): ManualRow[] {
  const out=new Map<string, ManualRow>();
  const batch=detected.some(d=>d.id==='batch');
  const days=detected.some(d=>d.ops.includes(3));
  for(const row of manual){
    if(!row.context&&((batch&&row.id==='batch')||(days&&row.id==='weekdays')))continue;
    if(!out.has(row.id)||row.context)out.set(row.id,row);
  }
  for(const d of detected){
    const prev=out.get(d.id);
    // Solo una fila manual previa puede aportar el contexto completo de ejecución.
    out.set(d.id,prev?{...prev,ops:union(prev.ops,d.ops)}:base(d));
  }
  return [...out.values()];
}

export async function collectReviews(tasks:Record<string,()=>Promise<Detection[]>>){
  const entries=Object.entries(tasks);
  const results=await Promise.allSettled(entries.map(async ([,run])=>run()));
  const rows:Detection[]=[],missing:string[]=[];
  results.forEach((result,i)=>{
    if(result.status==='fulfilled')rows.push(...result.value);
    else missing.push(entries[i][0]);
  });
  return {rows,missing};
}
