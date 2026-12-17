export type Phase = 'pendiente'|'preparada'|'comprobar'|'seguimiento'|'incidencia'|'revertida'|'cerrada'|'descartada';
export type Run = {
  id:number; phase:Phase; value:string; changes:number; history:string[];
  // Copia de la propuesta preparada. La versión persistente incluye las operaciones ficticias.
  snapshot?:{value:string;draft?:unknown};
  checks:{day:number;result:string}[];
};
