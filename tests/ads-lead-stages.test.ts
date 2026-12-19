import { expect,it,vi } from 'vitest';
import { saveAdsStageConfigAction } from '@/lib/ads/stages/actions';
import { listGhlPipelines } from '@/lib/ads/stages/pipelines';
import { saveStageConfig } from '@/lib/ads/stages/store';
vi.mock('@/lib/auth/permissions',()=>({requirePermission:vi.fn(async()=>({tenantId:'tenant',id:10,name:'Piloto'}))}));
vi.mock('@/lib/ads/stages/pipelines',()=>({listGhlPipelines:vi.fn()}));
vi.mock('@/lib/ads/stages/store',async importOriginal=>({
  ...await importOriginal<typeof import('@/lib/ads/stages/store')>(),
  getStageView:vi.fn(async()=>({connection:{connected:true},authorized:true})),saveStageConfig:vi.fn(async()=>({version:2}))
}));
const client='00000000-0000-4000-8000-000000000001';
const cfg={pipelineId:'pipeline',enabled:true,steps:[{id:'registro',label:'Registro',kind:'step'},{id:'asistencia',label:'Asistencia',kind:'qualified'},{id:'compra',label:'Compra',kind:'won'}]};
it('contrasta la subcuenta y rechaza embudos desconocidos, etapas renombradas o reordenadas',async()=>{
  for(const steps of [[],[...cfg.steps].reverse(),cfg.steps.map(s=>({...s,label:s.label+'2'}))]){
    vi.mocked(listGhlPipelines).mockResolvedValueOnce({ok:true,pipelines:[{id:'pipeline',name:'A',steps}]});
    expect(await saveAdsStageConfigAction(client,cfg,1)).toMatchObject({ok:false});
  }
  expect(saveStageConfig).not.toHaveBeenCalled();
  vi.mocked(listGhlPipelines).mockResolvedValueOnce({ok:true,pipelines:[{id:'pipeline',name:'A',steps:cfg.steps}]});
  expect(await saveAdsStageConfigAction(client,cfg,1)).toMatchObject({ok:true,version:2});
  expect(listGhlPipelines).toHaveBeenLastCalledWith('tenant',client);
  expect(saveStageConfig).toHaveBeenLastCalledWith('tenant',client,cfg,1,'Piloto');
});
it('si GoHighLevel no responde, se conserva la opción de apagar la recepción',async()=>{
  vi.mocked(listGhlPipelines).mockClear().mockResolvedValue({ok:false,error:'Sin conexión'});
  expect(await saveAdsStageConfigAction(client,cfg,1)).toMatchObject({ok:false});
  expect(await saveAdsStageConfigAction(client,{...cfg,enabled:false},1)).toMatchObject({ok:true});
  expect(listGhlPipelines).toHaveBeenCalledTimes(1);
});
