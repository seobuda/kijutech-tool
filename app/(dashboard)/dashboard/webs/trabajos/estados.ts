import type { Tono } from '@/components/ui/piezas';

export const ESTADO: Record<string, { l: string; t: Tono }> = {
  programada: { l: 'Programado', t: 'info' },
  preparando: { l: 'Preparando', t: 'info' },
  lista: { l: 'Pendiente de aprobar', t: 'aviso' },
  aplicando: { l: 'Trabajando', t: 'info' },
  pausada: { l: 'Parado', t: 'mal' },
  por_revisar: { l: 'Pendiente de revisar', t: 'aviso' },
  deshaciendo: { l: 'Deshaciendo', t: 'info' },
  aceptada: { l: 'Revisado', t: 'bien' },
  deshecha: { l: 'Deshecho', t: 'neutro' },
  cancelada: { l: 'Cancelado', t: 'neutro' },
  fallida: { l: 'No se pudo', t: 'mal' }
};
export const VIVO = ['programada', 'preparando', 'aplicando', 'deshaciendo'];
export const TE_TOCA = ['lista', 'por_revisar', 'pausada'];
export const cuando = (d: Date) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
