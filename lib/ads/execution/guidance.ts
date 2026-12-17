import cases from '@/lib/ads/execution/cases.json';

// Solo enlaces semánticos explícitos. Un hallazgo no otorga por sí solo permiso para cambiar la cuenta.
const links:Record<string,number[]> = {
  bajar_presupuesto_capacidad:[39], redistribuir_presupuesto:[35],
  estrategia_menos_exigente:[44], pasar_a_conversiones:[44],
  programacion_horaria:[1,4], revisar_franja_horaria:[2], exclusion_de_datos:[61],
  subir_tope_cpc:[40], pausar_palabra:[20], exactas_desde_pmax:[19],
  redes_prioridad_baja:[27,28], palabras_desde_organico:[19], ampliar_zona:[10]
};

export function relatedActions(key:unknown,entity=''){
  if(key==='ajuste_dispositivo'){
    const [campaign,device]=entity.split(':');
    if(!/^\d+$/.test(campaign)) return [];
    return cases.filter(c=>c.id===(device==='MOBILE'?24:device==='TABLET'?26:0)).map(({id,title,check,guard})=>({id,title,check,guard}));
  }
  if(typeof key!=='string'||!Object.hasOwn(links,key)) return [];
  return cases.filter(c=>links[key].includes(c.id)).map(({id,title,check,guard})=>({id,title,check,guard}));
}
