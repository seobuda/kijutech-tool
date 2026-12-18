import {it,expect,vi,afterEach} from 'vitest';
import {adCheckScope,adChecks,adInventory,exactAdChecks} from '@/lib/ads/paused-ad-check';
import {checkTrialBatch,exactTrialChecks} from '@/lib/ads/trial-channel';
const customer='1234567890', campaign='12', group='34', enabled=['1','2','3'];
const scope={customer,campaign,group,enabled,source:'1',pause:'3',reviewed:true,
  currentUrl:'https://example.org/a',finalUrl:'https://example.org/b',headlines:['Uno','Dos','Tres'],
  descriptions:['Texto uno','Texto dos'],expires:Date.now()+3600000};
afterEach(()=>vi.unstubAllEnvs());
function setup(){
  vi.stubEnv('BASE_URL','http://127.0.0.1:3217');
  vi.stubEnv('ADS_TRIAL_TENANT','local');
  vi.stubEnv('ADS_ANALYSIS_CUSTOMER',customer);
  vi.stubEnv('ADS_TRIAL_CUSTOMER','9999999999');
  vi.stubEnv('ADS_PAUSED_AD_CHECK',JSON.stringify(scope));
}
it('exige campaña pausada, origen y tres anuncios verificados',()=>{
  const rows=enabled.map(id=>({campaign:{id:campaign,status:'PAUSED'},adGroup:{id:group},
    adGroupAd:{status:'ENABLED',ad:{id,type:'RESPONSIVE_SEARCH_AD',finalUrls:[scope.currentUrl]}}}));
  expect(adInventory(scope,rows)).toEqual(enabled);
  expect(()=>adInventory(scope,rows.slice(1))).toThrow();
  rows[0].campaign.status='ENABLED';
  expect(()=>adInventory(scope,rows)).toThrow();
});
it('solo reconoce las dos operaciones exactas, con revisión y alcance vigente',()=>{
  setup();
  const ops=adChecks(scope,enabled);
  expect(exactTrialChecks(customer,ops)).toBe(true);
  expect(exactAdChecks(customer,ops.slice(1))).toBe(false);
  expect(exactAdChecks(customer,JSON.parse(JSON.stringify(ops).replace('PAUSED','ENABLED')))).toBe(false);
  expect(adCheckScope('9999999999')).toBeNull();
  const now=Date.now(), context={label:'paused-ads',enabled,currency:'EUR',before:{customer,checkedAt:now,campaigns:[{id:campaign,status:'PAUSED'}]}};
  const check=(time:number)=>checkTrialBatch(customer,ops,{analysis:customer,trial:'9999999999'},context,time);
  expect(check(now)).toBeNull();
  expect(check(now+60001)).toBeTruthy();
  context.before.campaigns[0].status='ENABLED';
  expect(check(now)).toBeTruthy();
  vi.stubEnv('ADS_PAUSED_AD_CHECK',JSON.stringify({...scope,reviewed:false}));
  expect(exactTrialChecks(customer,ops)).toBe(false);
  vi.stubEnv('ADS_PAUSED_AD_CHECK',JSON.stringify({...scope,expires:now-1}));
  expect(exactTrialChecks(customer,ops)).toBe(false);
});
