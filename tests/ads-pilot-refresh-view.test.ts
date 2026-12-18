import {PeriodPicker} from '@/app/(dashboard)/dashboard/ads/_ui/period-picker';
import {ViewSelect} from '@/app/(dashboard)/dashboard/ads/_ui/view-select';
import {it,expect,vi} from 'vitest';
import {createElement as el} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {AccountHeaderView} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/account-header';
import {RequestReview} from '@/app/(dashboard)/dashboard/ads/_piloto/review-request';
vi.mock('next/navigation',()=>({useRouter:()=>({refresh:vi.fn()}),useSearchParams:()=>new URLSearchParams("vista=informe"),usePathname:()=>'/dashboard/ads/cuentas/demo'}));
vi.mock('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/account-crumb',()=>({AccountCrumb:()=>null}));
vi.mock('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/check-account-action',()=>({}));
vi.mock('@/app/(dashboard)/dashboard/ads/_piloto/request-actions',()=>({}));
it('pliega fechas y muestra una sola selección de mes sin perder la vista',()=>{
  const html=render(el(PeriodPicker,{today:'2026-12-18',period:{key:'30',from:'2026-11-18',to:'2026-12-17',
    days:30,compare:true,prevFrom:'2026-10-19',prevTo:'2026-11-17',notice:null}}));
  expect(html).toMatch(/<details(?![^>]*open)[^>]*><summary[^]*?Cambiar periodo[^]*?Personalizado[^]*?<\/details>/);
  expect(html).toContain('vista=informe&amp;p=7');
  expect(html.split('</details>')[1]).toContain('frente a');
  const months=render(el(ViewSelect,{label:'Mes',value:'11',options:['10','11','12'].map(value=>({value,label:value,href:'?mes='+value}))}));
  expect(months.match(/<select/g)).toHaveLength(1);
  expect(months).toMatch(/<option value="11" selected/);
});
it('un piloto puede pedir revisión y distinguir las fuentes aun sin ficha vinculada',()=>{
  const h={id:'demo',name:'Brain-LAB',customerIdLabel:'000-000-0000',simulated:false,level:null,clientId:null,clientName:null,
    freshness:'Datos completos hasta ayer · última descarga hoy 06:30',nextReview:null,reviewOverdue:false,
    readings:['Estructura · ayer 12:00','Métricas · hoy 06:30','Cambios · hoy 09:00'],unchecked:[],stateFailed:false,gads:null};
  const pilot=render(el(AccountHeaderView,{h,canEdit:true}));
  const reader=render(el(AccountHeaderView,{h,canEdit:false}));
  const note=render(el(RequestReview,{kind:'vinculo',sourceId:'demo'}));
  expect(pilot).toContain('Comprobar cambios');
  expect(reader).not.toContain('Comprobar cambios');
  expect(reader).toContain('Últimas lecturas');
  expect(pilot).toContain('/integraciones');
  expect(note).toContain('Registrar en Hoy');
});
