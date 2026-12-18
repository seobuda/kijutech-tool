'use client';
import type { exerciseStep,Progress } from '@/lib/ads/preview/exercise-actions';
import { money } from '@/lib/ads/format';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { TrainingCase } from '@/lib/ads/execution/sandbox';
import { advance, start, reversible, reviews, summarize, type Event, type Run } from '@/lib/ads/execution/training';
import { checklist } from '@/lib/ads/execution/checklist';

const groups = ['Horarios','Zonas','Palabras','Dispositivos','Redes','Presupuesto','Pujas','Anuncios','Destinos','Medición'];
const group = (id:number)=>groups[[6,11,23,26,32,39,45,53,58,65].findIndex(x=>id<=x)];
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const field='rounded-md border bg-background px-2 py-1.5 text-sm min-w-0';
const states={pendiente:'Pendiente',preparada:'Revisar',comprobar:'Por verificar',seguimiento:'Seguimiento',incidencia:'Incidencia',revertida:'Restaurada',cerrada:'Evaluada',descartada:'Descartada'};

export function Pilot65({rows,saved,save,initial}:{initial?:number;rows:TrainingCase[];saved?:Progress|null;
  save?:(id:number,revision:number,step:string,scenario:string)=>ReturnType<typeof exerciseStep>}) {
  const [progress,setProgress]=useState<Progress>(saved??{});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [runs,setRuns]=useState<Record<number,Run>>({});
  const first=Math.max(0,rows.findIndex(r=>r.id===initial));
  const [selected,select]=useState(rows[first]?.id??1);
  const [query,search]=useState('');
  const [area,filter]=useState('');
  const [status,show]=useState('');
  const [page,go]=useState(Math.floor(first/6));
  const [scenario,setScenario]=useState({id:0,value:'estable'});
  const [notice,announce]=useState('');
  const state=(c:TrainingCase)=>progress[c.id]?.run??runs[c.id]??start(c);
  const visible=rows.filter(c=>(!area||group(c.id)===area)&&(!status||state(c).phase===status)&&
    norm([c.id,c.title,c.reason,group(c.id)].join(' ')).includes(norm(query.trim())));
  const pages=Math.max(1,Math.ceil(visible.length/6));
  const index=Math.min(page,pages-1);
  const slice=visible.slice(index*6,index*6+6);
  const c=slice.find(item=>item.id===selected)??slice[0];
  const result=scenario.id===c?.id?scenario.value:'estable';
  function setResult(value:string){setScenario({id:c.id,value})}
  function changed(next:Run){
    if(status && next.phase!==status) announce('El caso '+c.id+' ha cambiado de estado y ha salido del filtro.');
    else announce('');
  }
  const r=c?state(c):null;
  const stats=summarize(rows.map(state));
  async function act(event:Event|{type:'reiniciar'}){
    if(busy) return;
    if(save){
      setBusy(true);
      setError('');
      try{
        const response=await save(c.id,progress[c.id]?.revision??0,event.type,result);
        if(response.ok){changed(response.data.run);setProgress(old=>({...old,[c.id]:response.data}))}
        else setError(response.error);
      }catch{setError('No se pudo confirmar el paso. Recarga antes de repetirlo.')}
      finally{setBusy(false)}
      return;
    }
    const next=event.type==='reiniciar'?start(c):advance(c,state(c),event);
    changed(next);
    setRuns(old=>({...old,[c.id]:next}));
  }
  function review(day:number){
    const before={spend:day*50,qualified:day*2,leads:day*4,days:day,mature:day>=7};
    const after={...before,spend:day*(result==='mejora'?40:result==='empeora'?60:50)};
    act({type:'revisar',day,before,after});
  }
  return <div className="space-y-3 text-sm">
    <p role="status">{notice}</p>
    <p className="text-muted-foreground">Simulación · Datos ficticios. {save?'Progreso guardado en tu cuenta de pruebas.':'El progreso se borra al salir.'}</p>
    <div className="flex flex-wrap gap-2">
      <input type="search" aria-label="Buscar operación" className={field+' basis-48 flex-1'} placeholder="Buscar acción o número" value={query} onChange={e=>{search(e.target.value);go(0)}}/>
      <select aria-label="Área" className={field} value={area} onChange={e=>{filter(e.target.value);go(0)}}>
        <option value="">Todas las áreas</option>{groups.map(g=><option key={g}>{g}</option>)}
      </select>
      <select aria-label="Estado" className={field} value={status} onChange={e=>{show(e.target.value);go(0)}}>
        <option value="">Todos los estados</option>{Object.entries(states).map(([v,label])=><option value={v} key={v}>{label}</option>)}
      </select>
    </div>
    {!c||!r?<p role="status">No hay casos con esos filtros.</p>:<div className="grid gap-4 lg:grid-cols-2">
      <div>
        <div className="divide-y rounded-lg border">
          {slice.map(item=><button type="button" key={item.id} aria-pressed={item===c}
            onClick={()=>{select(item.id);setError('');announce('');setScenario({id:item.id,value:'estable'})}} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted aria-pressed:bg-muted aria-pressed:font-semibold">
            <span>{item.id} · {item.title}</span>
            <span className="text-xs text-muted-foreground">{states[state(item).phase]}</span>
          </button>)}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <Button size="sm" variant="outline" disabled={!index} onClick={()=>go(index-1)}>Anterior</Button>
          <span className="text-xs">{index+1} de {pages} · {visible.length} casos</span>
          <Button size="sm" variant="outline" disabled={index+1>=pages} onClick={()=>go(index+1)}>Siguiente</Button>
        </div>
      </div>
      <div key={c.id} className="min-w-0 space-y-3 rounded-lg border p-4">
        <p className="text-xs text-muted-foreground">{group(c.id)} · {c.role} · {c.manual?'Guía manual':c.count===1?'1 paso técnico':c.count+' pasos técnicos'}</p>
        <h3 className="font-semibold">{c.title}</h3>
        <p>{c.reason}</p>
        {c.saving!==null&&<p>Gasto de referencia a 30 días · {money(c.saving,'EUR')}</p>}
        <dl className="grid grid-cols-2 gap-3 break-words rounded-md bg-muted p-3">
          <div><dt className="text-xs">Antes</dt><dd>{c.before}</dd></div>
          <div><dt className="text-xs">Propuesta</dt><dd>{c.after}</dd></div>
        </dl>
        <p className="text-xs text-muted-foreground">{c.guard}</p>
        {c.manual&&<ol className="list-decimal space-y-2 pl-4">{checklist(c.id).map(step=><li key={step.action}><details><summary>{step.action}</summary>{step.verify}{step.rollback&&<p>Para volver atrás, {step.rollback.toLowerCase()}.</p>}</details></li>)}</ol>}
        {c.count>0&&
          <fieldset disabled={busy} className="min-w-0 space-y-2" aria-live="polite">
            {error&&<p role="alert">{error}</p>}
            {busy&&<p>Guardando…</p>}
            {r.phase==='pendiente'&&<div className="flex gap-2">
              <Button size="sm" disabled={!c.detected} onClick={()=>act({type:c.manual?'guiar':'preparar'})}>{c.manual?'Pasos revisados. Ensayar':'Preparar ensayo'}</Button>
              <Button size="sm" variant="outline" onClick={()=>act({type:'descartar'})}>Descartar</Button>
            </div>}
            {r.phase==='preparada'&&<>
              <p>En el ejemplo, {c.role.toLowerCase()} autoriza el cambio. Se modificará solo la copia ficticia.</p>
              <Button size="sm" onClick={()=>act({type:'confirmar',role:c.role,readback:r.snapshot?.value??''})}>Confirmar simulación</Button>
            </>}
            {r.changes>0&&<p>Estado simulado · {r.value}</p>}
            {r.phase==='comprobar'&&<>
              <p>{c.check}</p>
              <div className="flex flex-wrap gap-2"><Button size="sm" onClick={()=>act({type:'verificar'})}>Coincide</Button>
                <Button size="sm" variant="outline" onClick={()=>act({type:'incidencia'})}>Hay diferencias</Button></div>
            </>}
            {r.phase==='seguimiento'&&<div className="flex flex-wrap gap-2">
              <select className={field} aria-label="Escenario de coste por lead cualificado" value={result} onChange={e=>setResult(e.target.value)}>
                <option value="estable">Coste estable</option><option value="mejora">Coste −20 %</option><option value="empeora">Coste +20 %</option>
              </select>
              <Button size="sm" onClick={()=>review(reviews[r.checks.length])}>Simular día {reviews[r.checks.length]}</Button>
            </div>}
            {r.phase==='incidencia'&&<p>Seguimiento detenido. Revisar la diferencia con el responsable.</p>}
            {r.checks.map(t=><p key={t.day}>Día {t.day} · {t.result}</p>)}
            {reversible(c,r)&&<Button size="sm" variant="outline" onClick={()=>act({type:'revertir'})}>Restaurar ejemplo</Button>}
            {r.history.length>0&&<details className="text-xs"><summary>Historial del ensayo</summary>{r.history.join(' → ')}</details>}
            {r.phase!=='pendiente'&&<Button size="sm" variant="outline" onClick={()=>act({type:'reiniciar'})}>Reiniciar práctica</Button>}
          </fieldset>}
      </div>
    </div>}
    {stats.total>0&&<p>Ensayos evaluados · {stats.total} · Mejoran {stats.better} · Empeoran {stats.worse}</p>}
  </div>;
}
