import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {it,expect,vi} from 'vitest';
import {Pilot65} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/pilot65';
import {trainingCases} from '@/lib/ads/execution/sandbox';
import {ActividadView,EsperaView} from '@/app/(dashboard)/dashboard/ads/hoy-views';
import {ReviewNote} from '@/app/(dashboard)/dashboard/ads/_piloto/review-note';

vi.mock('next/navigation',()=>({useRouter:()=>({refresh:vi.fn()}),usePathname:()=>'/dashboard/ads',useSearchParams:()=>new URLSearchParams()}));

it('cada acceso directo selecciona el caso y la página correctos, sin ofrecer ejecución real',()=>{
  const rows=trainingCases();
  for(const [index,item] of rows.entries()){
    const html=render(h(Pilot65,{rows,initial:item.id}));
    expect(html).toContain(Math.floor(index/6)+1+' de 11 · 65 casos');
    expect(html).toContain('Simulación · Datos ficticios');
    expect(html.match(/aria-pressed="true"[^>]*><span>(\d+) ·/)?.[1]).toBe(String(item.id));
    expect(html).not.toContain('Aplicar en Google');
  }
});
it('las mediciones pendientes enlazan con su resultado y una consulta incompleta no afirma un cero',()=>{
  const props={waiting:[],following:[],ctx:{canEdit:false,proposed:[],mio:false}};
  expect(render(h(EsperaView,{...props,incomplete:true}))).not.toContain('Nada esperando');
  const html=render(h(EsperaView,{...props,pending:[{accountId:'cuenta',id:'res',account:'Demo',clientId:null,
    title:'Prueba',date:'2026-03-01',simulated:true,reason:'esperando'}]}));
  expect(html).toContain('Simulación');
  expect(html).toContain('vista=resultados&amp;resultado=res#resultado-res');
});
it('la supervisión tiene destino y la revisión es interna',()=>{
  const data={changes:[],diag:null,mio:false};
  expect(render(h(ActividadView,data))).not.toContain('Por supervisar');
  const html=render(h(ActividadView,{...data,supervision:[{kind:'revision',accountId:'cuenta',account:'Ejemplo',title:'Pendiente',findingId:null}]}));
  expect(html).toContain('/cuentas/cuenta?vista=revision');
  expect(render(h(ReviewNote,{accountId:'cuenta',id:'res',reason:'sin_datos'}))).toContain('no cambia ninguna campaña');
});
