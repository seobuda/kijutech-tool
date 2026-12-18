import {describe,expect,it} from 'vitest';
import {exceptions,type Finding} from '@/lib/ads/pilot-supervision';
import {todayHeadline,todayCounts} from '@/lib/ads/hoy-cartera';

const a={accountId:'cuenta',name:'Ejemplo',reviewOverdue:true,simulated:false};
const f:Finding={accountId:a.accountId,id:'urgente',title:'Medición',daysOpen:1,severity:'alta',fyi:false,
  lastResponse:null,overdue:false,postponesLeft:2,simulated:false,responses:[]};

describe('supervisión de la jornada',()=>{
  it('deduplica y separa simulaciones, otras cuentas y avisos informativos',()=>{
    const rows=exceptions([f,f,{...f,id:'info',fyi:true},{...f,id:'otra',accountId:'b'},
      {...f,id:'sim',simulated:true},{...f,id:'hoy',daysOpen:0}],[a,a]);
    expect(rows.map(r=>r.kind)).toEqual(['urgente','revision']);
    expect(exceptions([f],[])).toEqual([]);
  });
  it('la revisión no expone notas y los retrasos no puntúan al gestor',()=>{
    const reason={...f,id:'r',lastResponse:'cliente_lo_quiere',responses:[{response:'cliente_lo_quiere',reason:' '}]};
    const later={...f,id:'l',overdue:true,lastResponse:'posponer',postponesLeft:0};
    const rows=exceptions([later,reason,{...reason,id:'ok',responses:[{response:'cliente_lo_quiere',reason:'privado'}]}],[a]);
    expect(rows.map(r=>r.kind)).toEqual(['motivo','aplazada','revision']);
    expect(JSON.stringify(rows)).not.toContain('privado');
  });
  it('una medición que requiere atención no se anuncia como plazo incumplido',()=>{
    const counts=todayCounts({urgent:[],overdue:[],decide:{decisions:[],fyi:[],below:[]},lots:[],waiting:[],following:[]},0);
    const h=todayHeadline({...counts,vencido:2},{checked:1,total:1,evaluated:true,reviews:2});
    expect(h.text).not.toContain('vencido');
    expect(h.bands[0].label).toBe('2 por revisar');
    expect(h.tone).toBe('warning');
  });
});
