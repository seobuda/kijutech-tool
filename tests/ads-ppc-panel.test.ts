import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
import {PPC_IDS} from '@/lib/ads/ppc-types';
import {PpcPanel} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/ppc-panel';

const actions=vi.hoisted(()=>({loadPpcAction:vi.fn(),preparePpcAction:vi.fn(),confirmAdsWriteAction:vi.fn(),cancelAdsWriteAction:vi.fn()}));
vi.mock('@/lib/ads/write-actions',()=>actions);
vi.mock('next/navigation',()=>({useRouter:()=>({refresh:vi.fn()})}));
const render=(initial:number,simulated=false)=>renderToStaticMarkup(createElement(PpcPanel,{accountId:'test',name:'Cuenta local',initial,simulated}));

it('solo las 59 operaciones admitidas se pueden preseleccionar y abrir, sin consultas ni confirmación inmediata',()=>{
  expect(PPC_IDS).toHaveLength(59);
  for(const initial of PPC_IDS){
    const html=render(initial);
    expect(html).toMatch(/<details[^>]*open=""/);
    expect(html).toMatch(new RegExp('<option[^>]*value="'+initial+'"[^>]*selected=""'));
    expect(html).toContain('Consultar campañas');
    expect(html).not.toContain('Confirmar y aplicar');
    expect(html).toContain('Cuenta real');
  }
  expect(render(17)).not.toMatch(/<details[^>]*open=""/);
  expect(render(0)).not.toMatch(/<details[^>]*open=""/);
  expect(render(47,true)).toContain('Cuenta simulada');
  expect(render(47,true)).toContain('practica=47#practica');
  expect(render(47,true)).not.toContain('Consultar campañas');
  for(const action of Object.values(actions))expect(action).not.toHaveBeenCalled();
});
