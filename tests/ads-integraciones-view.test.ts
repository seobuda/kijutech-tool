import {it,expect,vi} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import { AccountForms } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/integraciones/account-forms';

vi.mock('next/navigation',()=>({useRouter:()=>({refresh:vi.fn()})}));
vi.mock('@/lib/ads/ghl/actions',()=>({}));
const props = {
  accountId:'A',clientId:'C',version:1,blocked:false,edit:true,admin:true,
  forms:[{id:'presupuesto',name:'Pedir presupuesto',accountId:'A',campaignNativeId:'12345',mapped:true},
    {id:'contacto',name:'Contacto',accountId:null,campaignNativeId:null,mapped:false}],
  campaigns:[{accountId:'A',name:'Captación local',nativeId:'12345'}]
};

it('solo administración ve el alta y el junior puede consultar el reparto',()=>{
  const alta=renderToStaticMarkup(createElement(AccountForms,{...props,status:null}));
  const junior=renderToStaticMarkup(createElement(AccountForms,{...props,admin:false,status:'ok'}));
  const sinPermiso=renderToStaticMarkup(createElement(AccountForms,{...props,admin:false,status:null}));
  expect(alta).toContain('ID del formulario de Ads');
  expect(alta).toContain('type="password"');
  expect(sinPermiso).not.toContain('type="password"');
  expect(junior).not.toContain('Guardar formularios');
  expect(junior).toContain('Captación local');
  expect(junior).toContain('Actualizar formularios');
  expect(junior).toMatch(/type="checkbox"[^>]*disabled/);
});
