export const steps = {
  changes:'Historial de cambios',
  campaigns:'Campañas, presupuestos y horarios',
  policies:'Políticas de anuncios y palabras clave',
  pages:'Páginas de destino',
  metrics:'Rendimiento y conversiones',
  grupo:'Grupos de anuncios',
  palabra:'Rendimiento de palabras clave',
  anuncio:'Rendimiento de anuncios',
  segments:'Segmentos y comparativas',
  keywords:'Palabras clave y términos de búsqueda',
  today:'Actividad de hoy',
  review:'Revisión de alertas'
} as const;
export type RefreshStep = keyof typeof steps;
export const stepKeys=Object.keys(steps) as RefreshStep[];
export function currentStep(result:unknown){
  const key=(result as {phase?:unknown}|null)?.phase;
  return stepKeys.find(k=>k===key);
}
export function entryDue(last:Date,now:Date,zone:string|null){
  const format=new Intl.DateTimeFormat('sv-SE',{timeZone:zone||'Europe/Madrid'});
  return +now- +last>=7200000 || format.format(now)!==format.format(last);
}
