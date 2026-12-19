// Cada detección invita a contrastar evidencia. No autoriza ni define un cambio en Google.
export type Detection = {
  ops:number[]; id:string; source:string; title:string; detail:string; href:string;
  action:string; priority:number; period?:string; campaignId?:string;
};
