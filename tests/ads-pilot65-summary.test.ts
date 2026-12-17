import { expect,it } from 'vitest';
import { observedSummary } from '@/lib/ads/execution/observed-summary';

const row={campaignNativeId:'1',device:'MOBILE',dayOfWeek:'MONDAY',hour:6,clicks:20,cost:50,conversions:0.25};
const input={from:'2026-01-01',to:'2026-03-31',rows:[row,{...row,device:'DESKTOP',hour:7,clicks:100,cost:20,conversions:10}]};
it('el análisis aislado distingue horas y conserva la atribución fraccional',()=>{
  expect(observedSummary(input)).toMatchObject({clicks:120,spend:70,conversions:10.25,highCostHours:[6],
    overnight:{clicks:20,spend:50,conversions:0.25}});
});
it('rechaza mezclas de cuentas, duplicados, datos personales y ventanas incorrectas',()=>{
  for(const sample of [{...input,to:'2026-04-01'},{...input,from:'2026-02-31'},{...input,rows:[]},
    {...input,rows:[row,row]},{...input,rows:[{...row,campaignNativeId:'2'}]},
    {...input,rows:[{...row,email:'demo@example.invalid'}]},{...input,rows:[{...row,cost:-1}]}]){
    expect(observedSummary(sample)).toBeNull();
  }
});
