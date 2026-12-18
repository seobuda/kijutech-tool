import type { Point } from '@/lib/ads/pilot-checkpoints';

export function earlySignal(points:Point[]){
  const last=points.filter(p=>p.state!=='futuro').sort((a,b)=>b.day-a.day)[0];
  return last?.state==='revisar' && [7,14,30].includes(last.day) ? {day:last.day,date:last.date} : null;
}
