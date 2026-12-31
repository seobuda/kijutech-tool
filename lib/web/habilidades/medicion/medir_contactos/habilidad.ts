import 'server-only';

import { txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { llamar } from '@/lib/web/runs/protocolo';

export const medir_contactos: Receta = {
  key: 'medir_contactos',
  area: 'medicion',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Contar los contactos',
  necesita: ['medicion.contactos'],
  antes: true,
  alcance: 'web',
  sigueViva: true,
  entradas: (i) => (web(txt(i.url)) ? [{ url: txt(i.url), clave: 'medir_contactos', etiqueta: 'Contar los contactos', datos: {} }] : []),
  planificar: async (ctx, e) => {
    const { medicion } = await llamar<{ medicion?: { activo: boolean; hash: string } }>(ctx.http, ctx.sitio, '/ajustes', {});
    if (!medicion) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe contar los contactos.' };
    if (medicion.activo) return { tipo: 'ya', motivo: 'Los contactos ya se estaban contando.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'medicion.contactos', hash: medicion.hash, activo: true }] }],
      vista: [{ etiqueta: 'En toda la web', antes: null, despues: 'Se apunta cada llamada, WhatsApp, correo y formulario enviado, sin datos de la persona.' }],
      // El aviso lo recoge Tag Manager: sin él se queda en la página.
      dudoso: /\bGTM-[A-Z0-9]{4,}\b/.test(html) ? null : 'No se ve Google Tag Manager en la web: hasta que se ponga, los contactos no se cuentan en ningún sitio.',
      espera: {}
    };
  },
  comprobar: (p) => (/<script[^>]*\bid=["']kijutech-medicion["']/i.test(p.html ?? '') ? null : 'El código que mide los contactos no sale en la página.')
};
