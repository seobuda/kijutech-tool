export type TechniqueStatus = 'Revisar' | 'Preparar' | 'Faltan datos' | 'Datos parciales' | 'Bloqueada' | 'Sin comprobar' | 'No aplica';
export type TechniqueRow = {
  id: number; title: string; family: string; status: TechniqueStatus; period: string;
  reason: string; guard: string; detail: string; href: string; action: string; covered:boolean; practice:string;
};
