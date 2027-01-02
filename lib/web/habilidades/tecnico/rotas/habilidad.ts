import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { abrirTextos, anclaVacia, comoEnlace, corto, direccion, filas, norm, pedidaEn, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Peticion, Plan, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { admitidos, plantillas, type Zona } from '@/lib/web/habilidades/comun/plantillas';
import { ConectorError, resolver } from '@/lib/web/runs/protocolo';
import { elegirDestino, mismaUrl, parecidas } from '@/lib/web/runs/rules';

/** Más páginas que estas no se tocan de una vez: mejor que una persona diga adónde llevarla. */
const MAX_DESDE = 25;
/** Adónde llevarla: la página publicada más parecida o, si no hay, la sección de la que colgaba. */
async function destinoDe(ctx: Ctx, url: string, titulo: string | null): Promise<{ url: string; titulo: string; exacta: boolean; seccion?: true } | 'ninguna' | 'varias'> {
  const d = elegirDestino(url, titulo, await ctx.publicadas());
  if (d !== 'ninguna') return d;
  const u = new URL(url);
  const madre = `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/[^/]+$/, '')}`;
  if (ruta(madre) === '/') return 'ninguna';
  const v = await ctx.estado(madre);
  return v.status === 200 && mismaUrl(v.finalUrl, madre) ? { url: madre, titulo: '', exacta: false, seccion: true } : 'ninguna';
}
const enlacesA = (html: string, pagina: string, rota: string) => extractPage(html, pagina).links.filter((l) => mismaUrl(l.url, rota)).length;
/** Los primeros dos y cuántos más. */
const algunas = (xs: string[]) => (xs.length > 2 ? `${xs.slice(0, 2).join(', ')} y ${xs.length - 2} más` : xs.join(' y '));
/** No hay adónde llevarla: que no exista está bien, lo que sobra son los enlaces. Se quitan de los textos y queda la frase. Null: no puede. */
async function quitarEnlaces(ctx: Ctx, rota: string, desde: string[]): Promise<Plan | null> {
  const peticiones: Peticion[] = [];
  const vista: Vista[] = [];
  const quedan: Record<string, number> = {};
  const aparte: string[] = [];
  let suelto = false;
  for (const url of desde) {
    const a = await abrirTextos(ctx, url);
    if ('plan' in a || a.html === null) { aparte.push(ruta(url)); continue; }
    // Con parámetros o sin ellos, es la misma página de WordPress: una vez basta.
    if (peticiones.some((p) => p.objeto?.tipo === a.pagina.objeto.tipo && p.objeto.id === a.pagina.objeto.id)) continue;
    const suyos = a.pagina.enlaces.filter((l) => { const x = direccion(l.url, a.pagina.url); return x && mismaUrl(x, rota); }).slice(0, 50);
    const hay = enlacesA(a.html, url, rota);
    if (hay > suyos.length) aparte.push(ruta(url));
    if (!suyos.length) continue;
    quedan[url] = Math.max(0, hay - suyos.length);
    // «Ver todas las ventas y contactar.»: si el enlace era la frase entera, sin él no dice nada.
    suelto ||= suyos.some((l) => anclaVacia(l.texto) || a.pagina.segmentos.some((s) => s.tipo !== 'li' && norm(s.texto) && norm(s.texto) === norm(l.texto)));
    peticiones.push({ objeto: a.pagina.objeto, busca: true, ops: suyos.map((l) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, quitar: true })) });
    vista.push({ etiqueta: ruta(url), url, antes: null, despues: suyos.map((l) => l.texto.trim() || 'Enlace sin texto (imagen o icono)').join(' · ') });
  }
  if (!peticiones.length) return null;
  const n = peticiones.reduce((s, p) => s + p.ops.length, 0);
  const avisos = [aparte.length && `Brain no puede quitar algún enlace en ${algunas(aparte)}: míralo en WordPress.`, suelto && 'Algún texto se queda suelto al quitar su enlace: mira si se entiende.'].filter(Boolean);
  return {
    tipo: 'cambiar', peticiones,
    vista: [{ etiqueta: n === 1 ? 'Se quita 1 enlace y queda su texto' : `Se quitan ${n} enlaces y queda su texto`, antes: null, despues: 'No hay una página a la que llevarla: la dirección sigue sin existir.' }, ...vista],
    espera: { rota, quedan, tambien: Object.keys(quedan) },
    dudoso: avisos.join(' ') || null
  };
}

const ZONA: Record<Zona, string> = { cabecera: 'la cabecera', cuerpo: 'una plantilla', pie: 'el pie', lateral: 'el lateral', otra: 'una plantilla' };
/** Por `sitio`, que se crea nuevo en cada tramo. Nunca por `http`: es la misma función para todas las webs. */
const LEIDAS = new WeakMap<object, ReturnType<typeof plantillas>>();
/** Los enlaces a la dirección rota que están en la cabecera, el pie o el lateral: salen en todas las páginas y se arreglan una vez. */
async function enPlantillas(ctx: Ctx, rota: string) {
  if (!ctx.puede('enlace.editar')) return [];
  // Una lectura por tramo: con veinte direcciones rotas serían cientos de peticiones iguales.
  const suyas = LEIDAS.get(ctx.sitio) ?? plantillas(ctx, ['cabecera', 'pie', 'lateral', 'otra']);
  LEIDAS.set(ctx.sitio, suyas);
  // Si no se pueden leer, la redirección sigue valiendo por sí sola.
  const ps = (await suyas.catch((err: unknown) => { if (err instanceof ConectorError && !err.red && err.status !== 401) return null; LEIDAS.delete(ctx.sitio); throw err; })) ?? [];
  return ps.flatMap((p) => {
    const suyos = p.enlaces.filter((l) => { const x = direccion(l.url, rota); return x && mismaUrl(x, rota); }).slice(0, 50);
    return suyos.length ? [{ objeto: p.objeto, zona: ZONA[p.zona], suyos }] : [];
  });
}

/** Direcciones que dan 404. Se redirigen si hay adónde; si no, se quitan los enlaces que llevan a ellas. Sin IA. */
export const rotas: Receta = {
  key: 'rotas',
  area: 'tecnico',
  version: 2,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Arreglar las direcciones rotas',
  necesita: ['redireccion.crear'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Dirección que no existe', datos: { desde: (Array.isArray(p.desde) ? p.desde : []).map((x) => txt(x)).filter(web) } })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    const u = new URL(e.url);
    if (ruta(e.url) === '/') return manual('La portada no se redirige.');
    if (u.search || /\.(?!html?$|php$)[a-z0-9]{2,5}$/i.test(u.pathname)) return manual('Es un archivo o una dirección con parámetros: hay que mirarla a mano.');
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la dirección para comprobarla.');
    if (v.status < 300) return ruta(v.finalUrl) === '/' ? manual('Ahora lleva a la portada: es mejor llevarla a una página parecida.') : { tipo: 'ya', motivo: 'La dirección ya no da error.' };
    if (v.status !== 404) return manual(v.status < 400 ? 'Sus redirecciones no llegan a ninguna página: hay que arreglarlas a mano.' : `Contesta con un error ${v.status}, no con un 404: hay que mirarlo a mano.`);
    if (!mismaUrl(v.finalUrl, e.url)) return manual('Ya tiene una redirección, pero lleva a una página que no existe: cámbiala en WordPress.');
    const [de] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (de?.objeto && de.estado === 'publish') return manual('WordPress la tiene publicada, pero no se abre: hay que ver por qué.');
    // Si quien revisa escribe otra dirección de la misma web, manda la suya.
    const pedida = ctx.nota ? pedidaEn(ctx.nota, ctx.origen) : null;
    const falta = (motivo: string): Plan => ({ tipo: 'manual', motivo, elige: true });
    if (ctx.nota && !pedida) return falta('Tiene que ser una página de esta web: escribe su dirección.');
    const d = pedida ? { url: pedida, titulo: '', exacta: true } : await destinoDe(ctx, e.url, de?.titulo ?? null);
    // Si WordPress la guarda sin publicar, puede que lo que toque sea volver a publicarla.
    const desde = e.datos.desde as string[];
    if (d === 'ninguna' && !de?.objeto && desde.length && desde.length <= MAX_DESDE && ctx.puede('enlace.editar')) {
      const plan = await quitarEnlaces(ctx, e.url, desde);
      if (plan) return plan;
    }
    if (d === 'ninguna') {
      if (de?.objeto) return falta('WordPress la guarda sin publicar: vuelve a publicarla o elige a cuál llevarla.');
      const fijos = desde.length ? await enPlantillas(ctx, e.url) : [];
      if (fijos.length) return falta(`El enlace «${corto(fijos[0].suyos[0].texto.trim() || 'sin texto')}» está en ${fijos[0].zona} y sale en muchas páginas: elige tú a cuál llevarlo.`);
      if (desde.length > MAX_DESDE) return falta(`La enlazan ${desde.length} páginas y ninguna se le parece: elige tú a cuál llevarla.`);
      if (desde.length && !ctx.puede('enlace.editar')) return falta('Ninguna página se le parece, y Brain no tiene permiso para quitar enlaces en esta web: elige tú a cuál llevarla.');
      if (desde.length) return falta('Ninguna página se le parece, y Brain no puede quitar los enlaces que llevan a ella: elige tú a cuál llevarla.');
      return falta('Ninguna página publicada se parece lo bastante: elige tú a cuál llevarla.');
    }
    if (d === 'varias') return falta(`Se parecen varias: ${parecidas(e.url, de?.titulo ?? null, await ctx.publicadas()).slice(0, 2).map((x) => ruta(x.url)).join(' y ')}. Elige tú.`);
    const a = await ctx.estado(d.url);
    if (a.status !== 200 || !mismaUrl(a.finalUrl, d.url)) return falta(pedida ? 'La página que has escrito no se abre bien.' : 'La página más parecida no se abre bien: elige tú a cuál llevarla.');
    const peticiones: Peticion[] = [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: u.pathname, hasta: comoEnlace(ctx, d.url), codigo: 301 }] }];
    const vista: Vista[] = [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(d.url), ...(d.titulo ? { contexto: d.titulo } : {}) }];
    for (const f of desde.length ? await enPlantillas(ctx, e.url) : []) {
      const ops = await admitidos(ctx, f.objeto, f.suyos.map((l) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, url: comoEnlace(ctx, d.url) })));
      if (!ops.length) continue;
      peticiones.push({ objeto: f.objeto, ops });
      vista.push({ etiqueta: `Enlace en ${f.zona}`, antes: ruta(e.url), despues: ruta(d.url), contexto: `Texto del enlace: «${f.suyos.filter((l) => ops.some((o) => o.ref === l.ref)).map((l) => l.texto.trim() || 'sin texto').join(' · ')}»` });
    }
    // El cambio del pie se mira en una de las páginas que lo enseñan.
    const muestra = peticiones.length > 1 ? desde[0] : null;
    const html = muestra ? await ctx.publica(muestra) : null;
    return {
      tipo: 'cambiar',
      peticiones,
      vista,
      dudoso: muestra && !html ? 'Brain no ha podido abrir la página que enseña ese enlace: míralo tú después.' : de?.objeto ? 'WordPress la guarda sin publicar: quizá sea mejor volver a publicarla.' : 'seccion' in d ? 'No hay una página parecida: se lleva a la sección de la que colgaba.' : d.exacta ? null : 'Se parecen, pero no son iguales: mira si tratan de lo mismo.',
      espera: { to: d.url, ...(muestra && html ? { fijo: e.url, habia: enlacesA(html, muestra, e.url), tambien: [muestra] } : {}) }
    };
  },
  sigueTocando: async (ctx, url, espera) => {
    const { status, finalUrl } = await ctx.estado(url);
    if (status === 404 && !espera.rota) return null;
    if (status === 404) {
      // Entre que se preparó y se aprueba pueden haberla recuperado, redirigido o publicado una que se le parece.
      const [de] = await resolver(ctx.http, ctx.sitio, [url]);
      if (mismaUrl(finalUrl, url) && !de?.objeto && (await destinoDe(ctx, url, null)) === 'ninguna') return null;
      return { hecho: false, motivo: 'Ahora sí hay adónde llevarla. No se ha quitado ningún enlace: elige la página aquí.' };
    }
    if (status >= 200 && status < 300) return { hecho: true, motivo: 'Ya no da error: no hacía falta tocarla.' };
    return { hecho: false, motivo: 'Brain no ha podido comprobar la dirección: la web no responde bien.' };
  },
  comprobar: (p, espera, url) => {
    if (espera.fijo && !mismaUrl(url, String(espera.fijo))) {
      if (p.status !== 200 || !p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
      return enlacesA(p.html, url, String(espera.fijo)) >= Number(espera.habia) ? 'El enlace de la cabecera o el pie sigue llevando a la dirección rota.' : null;
    }
    if (!espera.rota) return redirigir.comprobar(p, espera, url);
    if (mismaUrl(url, String(espera.rota))) return null;
    if (p.status !== 200 || !p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return enlacesA(p.html, url, String(espera.rota)) > ((espera.quedan as Record<string, number>)[url] ?? 0) ? 'El enlace roto sigue en la página.' : null;
  }
};
