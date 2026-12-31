import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, filas, norm, ruta, SIN_REPASAR, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { borradorBien, MAX_NUEVAS_MES, nuevasEsteMes, SIN_PAGINA, slugDe, todoLoQueHay, TOPE_MES } from '@/lib/web/habilidades/comun/pagina-nueva';
import { porque } from '@/lib/web/habilidades/comun/propuestas';
import { desmarcar, enLlano, fallo, marcar, negocioDe, nombresDe, sinMarcas, type Cambiado } from '@/lib/web/habilidades/idiomas/traducir/comparar';
import type { Ctx, Peticion, Plan, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { repasar, traducirTextos } from '@/lib/web/runs/ia';
import { ConectorError, leerSitio, llamar, type Op, type Segmento } from '@/lib/web/runs/protocolo';

const IDIOMAS: Record<string, string> = { es: 'castellano', ca: 'catalán', en: 'inglés', fr: 'francés', de: 'alemán', it: 'italiano', pt: 'portugués', nl: 'neerlandés', gl: 'gallego', eu: 'euskera' };
const codigo = (v: unknown) => txt(v, 20).toLowerCase().split(/[-_]/)[0];
const LEGAL = /(^|[/-])(aviso-legal|avis-legal|legal-notice|privacidad|privacitat|privacy|cookies?|condiciones|condicions|terms|terminos-y|termes-i|rgpd|gdpr|devoluciones)([/-]|$)/;
/** Un formulario de contacto: el buscador de la cabecera no cuenta. */
const CON_FORMULARIO = /<form\b(?:(?!<\/form)[\s\S])*?(?:<textarea\b|type=["']?(?:email|tel)\b)/i;
const SOLOS = /\b(translatepress|trp-language|weglot|gtranslate|gt_switcher)/i;
const MAX_LETRAS = 20_000;
const POR_PETICION = 50;
type Pieza = { id: string; que: string; viejo: string; etiquetas: string[]; max?: number; seg?: Segmento };

/** Los plugins encendidos. Null: el plugin de esa web es antiguo y no lo dice. */
async function plugins(ctx: Ctx): Promise<string | null> {
  try {
    const s = await llamar<{ plugins?: { archivo: string; activo?: boolean }[] }>(ctx.http, ctx.sitio, '/salud', {});
    return (s.plugins ?? []).filter((p) => p.activo !== false).map((p) => p.archivo).join(' ').toLowerCase();
  } catch (e) {
    if (e instanceof ConectorError && e.code === 'rest_no_route') return null;
    throw e;
  }
}

export const traducir: Receta = {
  key: 'traducir',
  area: 'idiomas',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'alto',
  accion: 'Traducir la página en borrador',
  necesita: ['contenido.crear', 'texto.sustituir', 'meta'],
  antes: true,
  sigueViva: false,
  // La dirección va vacía: lo que se crea es otra página y la original no cambia.
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url)) && codigo(p.idioma)).map((p) => ({ url: '', clave: `${txt(p.url)}#${codigo(p.idioma)}`, etiqueta: `Traducir al ${IDIOMAS[codigo(p.idioma)] ?? codigo(p.idioma)}: ${ruta(txt(p.url))}`, datos: { url: txt(p.url), idioma: codigo(p.idioma) } })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string, elige = false): Plan => ({ tipo: 'manual', motivo, ...(elige ? { elige } : {}) });
    const [url, cod] = [txt(e.datos.url), txt(e.datos.idioma)];
    const a = Object.hasOwn(IDIOMAS, cod) ? IDIOMAS[cod] : null;
    if (!a) return manual(`Brain no traduce a «${cod}»: tradúcela en WordPress.`);
    if (LEGAL.test(ruta(url).toLowerCase())) return manual('Es un texto legal: la traducción la tiene que dar un profesional.');
    const abierta = await abrirTextos(ctx, url);
    if ('plan' in abierta) return abierta.plan;
    const { pagina: p, html } = abierta;
    if (html === null) return manual('Brain no ha podido abrir la página: mira si funciona y encárgalo otra vez.');
    if (p.objeto.subtipo === 'product') return manual('Es un producto y duplicarlo crearía otro a la venta: tradúcelo en WordPress.');
    if (p.objeto.subtipo && !['page', 'post'].includes(p.objeto.subtipo)) return manual('Brain solo traduce páginas y artículos: tradúcela en WordPress.');
    if (p.meta.noindex) return { tipo: 'omitir', motivo: 'La página original está oculta a Google.' };
    const deCod = codigo(/<html[^>]*\slang=["']?([\w-]+)/i.exec(html)?.[1] ?? p.objeto.idioma ?? 'es');
    const de = Object.hasOwn(IDIOMAS, deCod) ? IDIOMAS[deCod] : null;
    if (!de) return manual(`Brain no traduce desde «${deCod}»: tradúcela en WordPress.`);
    if (deCod === cod) return { tipo: 'omitir', motivo: `La página ya está en ${a}.` };
    // Una portada en ese idioma no es la traducción de esta página: muchos plugins la señalan cuando falta.
    const unidas = extractPage(html, url).hreflang.filter((x) => codigo(x.lang) === cod);
    const suya = unidas.find((x) => ruta(url) === '/' || !new RegExp(`^/(${cod}([-_]\\w+)?/?)?$`, 'i').test(ruta(x.url)));
    if (suya) return { tipo: 'omitir', motivo: `Ya tiene su versión en ${a}: ${ruta(suya.url)}.` };

    if (SOLOS.test(html)) return manual('Los idiomas los lleva un plugin que traduce él mismo: se hace en su panel.');
    const enSitio = (await leerSitio(ctx.http, ctx.sitio)).entorno.idiomas;
    const suyos = Array.isArray(enSitio) ? enSitio.map(codigo) : [];
    const hay = await plugins(ctx);
    if (hay === null && suyos.length > 1) return manual('El plugin de Brain de esta web es antiguo y no dice quién lleva los idiomas: actualízalo.');
    if (hay && /translatepress|weglot|gtranslate/.test(hay)) return manual('Los idiomas los lleva un plugin que traduce él mismo: se hace en su panel.');
    // La copia heredaría el idioma y el grupo de traducciones de la original, y al guardarla se podrían soltar las que ya tiene.
    if (hay && /polylang/.test(hay)) return manual('Los idiomas los lleva Polylang y Brain todavía no sabe decirle de quién es la traducción: duplícala desde Polylang.');
    const conPlugin = suyos.length > 1;
    const todas = await todoLoQueHay(ctx);
    const enIdioma = todas.filter((c) => c.estado === 'publish' && new RegExp(`^/${cod}(/|$)`).test(ruta(c.url)));
    if (conPlugin ? !suyos.includes(cod) : !unidas.length && !enIdioma.length && !ctx.nota) return manual(`La web no tiene nada en ${a}.${conPlugin ? ' Añade antes ese idioma en su plugin.' : ' Si quieres empezar, escríbelo aquí.'}`, !conPlugin);
    if ((await nuevasEsteMes(ctx)).length >= MAX_NUEVAS_MES) return TOPE_MES;

    const conLetras = (t: string) => /\p{L}{2,}/u.test(sinMarcas(t));
    const deTexto = (id: string, que: string, t: string, max?: number): Pieza[] => (conLetras(t) ? [{ id, que, viejo: t.replace(/\s+/g, ' ').trim(), etiquetas: [], ...(max ? { max: Math.max(max, t.length) } : {}) }] : []);
    const cuerpo = p.segmentos.filter((s) => s.editable).flatMap((seg, i): Pieza[] => { const m = marcar(seg.html); return conLetras(m.texto) ? [{ id: `t${i + 1}`, que: /^h\d$/.test(seg.tipo) ? 'título' : 'texto', viejo: m.texto, etiquetas: m.etiquetas, seg }] : []; });
    if (!cuerpo.length) return manual('Brain no encuentra textos que traducir en esta página: tradúcela en WordPress.');
    // Sin nada guardado en la página, el plugin de SEO monta el título él solo con el de la copia.
    const g = p.meta.guardado ?? p.meta;
    const piezas = [...deTexto('titulo', 'Título de la página', p.titulo), ...(g.titulo ? deTexto('gt', 'Título para Google', p.meta.titulo ?? '', 60) : []), ...(g.descripcion ? deTexto('gd', 'Descripción para Google', p.meta.descripcion ?? '', 155) : []), ...cuerpo];
    const letras = (xs: { texto: string }[]) => xs.reduce((n, x) => n + x.texto.length, 0);
    if (piezas.reduce((n, x) => n + x.viejo.length, 0) > MAX_LETRAS) return manual('Es demasiado larga para Brain: tradúcela en WordPress.');
    const cerrados = p.segmentos.filter((s) => !s.editable && conLetras(s.texto));
    if (letras(cerrados) > letras(p.segmentos.filter((s) => s.editable))) return manual('Brain no puede cambiar la mayoría de los textos de esta página: tradúcela en WordPress.');

    const negocio = negocioDe(ctx.conocido);
    const nombres = nombresDe(cuerpo.filter((x) => x.que === 'texto').map((x) => x.viejo), deCod);
    const cambiados: Cambiado[] = [];
    const listas = new Map<string, string>();
    let sinRepasar = false;
    // Qué le pasó a cada texto la última vez: quien lo repite tiene que saberlo de todos, no solo del primero.
    const pegas = new Map<string, { pega: string; motivo: string }>();
    for (let intento = 0; intento < 3 && listas.size < piezas.length; intento++) {
      const quedan = piezas.filter((x) => !listas.has(x.id));
      const pega = quedan.flatMap((x) => (pegas.has(x.id) ? [`${x.id}, ${pegas.get(x.id)!.pega}`] : [])).slice(0, 12).join('; ');
      const ia = await traducirTextos(ctx.q, { titulo: p.titulo, ruta: ruta(url), de, a, textos: quedan.map((x) => ({ id: x.id, que: x.que, texto: x.viejo })), hechos: [...listas.values()].map(sinMarcas) }, [ctx.nota, pega && `La versión anterior no valía: ${pega}`].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      cambiados.push(...filas(v.cambiados).map((x) => ({ de: txt(x.de, 80), a: txt(x.a, 80) })).filter((x) => x.de && x.a && !cambiados.some((y) => y.de === x.de)));
      const dicho = new Map(filas(v.textos).map((x) => [txt(x.id, 20), txt(x.texto, 10_000).replace(/\s+/g, ' ')]));
      const mal = (x: Pieza, t: string) => fallo(x.viejo, t, x.etiquetas, { negocio, nombres, cambiados, max: x.max });
      const buenas = quedan.flatMap((x) => {
        const t = dicho.get(x.id) ?? '';
        const f = mal(x, t);
        if (f) pegas.set(x.id, { pega: f, motivo: enLlano(f) });
        return f ? [] : [{ x, id: x.id, que: `${x.que}, traducido al ${a}`, antes: x.viejo, texto: t }];
      });
      if (!buenas.length) continue;
      const rep = await repasar(ctx.q, 'traducir', `Traducir esta página del ${de} al ${a}. Cada pieza es la traducción de su "antes": se piden otro idioma y repetir lo que dice la página, así que eso no es un fallo. Es un fallo decir algo que el original no dice, perder algo que sí dice, cambiar el trato o sonar a traducción. Si corriges, deja las marcas ⟦1⟧, las cifras y los nombres como están. ${ctx.nota ?? ''}`.trim(), p, buenas.map(({ id, que, antes, texto }) => ({ id, que, antes, texto })));
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, buenas, (b, s) => !mal(b.x, s));
      sinRepasar ||= t.sinRepasar;
      buenas.filter((b) => !t.quedan.some((q) => q.id === b.id)).forEach((b, i) => pegas.set(b.id, { pega: t.fuera[i] ?? '', motivo: 'la segunda revisión no la ha dado por buena' }));
      for (const b of t.quedan) listas.set(b.id, b.texto);
    }
    // Una página a medio traducir es peor que ninguna: o van todas o no va.
    const falta = piezas.find((x) => !listas.has(x.id));
    if (falta) return manual(`Brain no ha sabido traducir «${sinMarcas(falta.viejo).slice(0, 40)}»${porque([pegas.get(falta.id)?.motivo ?? ''])}. Traduce la página en WordPress.`);

    const de_ = (id: string) => listas.get(id) ?? null;
    const titulo = de_('titulo') ?? p.titulo;
    const doble = todas.find((c) => norm(c.titulo) === norm(titulo) && norm(titulo) !== norm(p.titulo));
    if (doble) return manual(`Ya hay ${doble.estado === 'publish' ? 'una página' : 'un borrador'} que se llama «${titulo}»: mira si es la traducción.`);
    const ultima = (u: string) => ruta(u).split('/').filter(Boolean).at(-1) ?? '';
    const base = slugDe(titulo) || slugDe(`${ultima(url)}-${cod}`);
    const slug = todas.some((c) => ultima(c.url) === base) ? `${base}-${cod}` : base;
    // Sin plugin de idiomas, las traducciones suelen colgar de la portada de ese idioma.
    const padre = conPlugin || p.objeto.subtipo === 'post' ? undefined : enIdioma.find((c) => ruta(c.url).replace(/\/+$/, '') === `/${cod}` && c.objeto.subtipo !== 'post');
    const ops = cuerpo.flatMap((x): Op[] => { const nuevo = desmarcar(de_(x.id)!, x.etiquetas); return nuevo === x.seg!.html.trim() ? [] : [{ op: 'texto.sustituir', ref: x.seg!.ref, hash: x.seg!.hash, html: nuevo }]; });
    const google = { ...(de_('gt') ? { titulo: de_('gt')! } : {}), ...(de_('gd') ? { descripcion: de_('gd')! } : {}) };
    const cambiaGoogle = (google.titulo ?? g.titulo) !== g.titulo || (google.descripcion ?? g.descripcion) !== g.descripcion;
    const peticiones: Peticion[] = [{ objeto: null, ops: [{ op: 'contenido.crear', subtipo: p.objeto.subtipo ?? 'page', titulo, slug, desde_objeto: p.objeto, ...(padre ? { padre: padre.objeto.id } : {}) }] }];
    for (let i = 0; i < ops.length; i += POR_PETICION) peticiones.push({ objeto: null, nuevo: true, ops: ops.slice(i, i + POR_PETICION) });
    if (cambiaGoogle) peticiones.push({ objeto: null, nuevo: true, ops: [{ op: 'meta', ...google }] });

    const partes: { etiqueta: string; antes: string[]; despues: string[] }[] = [];
    for (const x of cuerpo) {
      if (!partes.length || x.que === 'título') partes.push({ etiqueta: x.que === 'título' ? sinMarcas(x.viejo).slice(0, 80) : 'Principio', antes: [], despues: [] });
      partes.at(-1)!.antes.push(sinMarcas(x.viejo));
      partes.at(-1)!.despues.push(sinMarcas(de_(x.id)!));
    }
    const usados = cambiados.filter((c) => c.de !== c.a && cuerpo.some((x) => x.viejo.includes(c.de) && de_(x.id)!.includes(c.a)));
    // Delante, solo la más importante: lo demás se lee al mirar el cambio.
    const [duda, ...otras] = [sinRepasar && SIN_REPASAR, cerrados.length && `${cerrados.length === 1 ? 'Queda un texto' : `Quedan ${cerrados.length} textos`} en ${de} que Brain no puede cambiar: «${cerrados[0].texto.trim().slice(0, 60)}».`, usados.length && `Nombres que cambian: ${usados.slice(0, 6).map((c) => `${c.de} → ${c.a}`).join(', ')}.`].filter((x): x is string => Boolean(x));
    const vista: Vista[] = [
      { etiqueta: 'Se crea en borrador', antes: null, despues: `Copia de ${ruta(url)} en ${a}, con el mismo diseño. Nadie la ve hasta que la publiques.\n${conPlugin ? `Antes, elige su idioma en WordPress y di de qué página es traducción.` : 'Después, pide a Brain que una las dos versiones.'}\nSus enlaces siguen llevando a las páginas en ${de}.${CON_FORMULARIO.test(html) ? ` Los campos del formulario también se quedan en ${de}: tradúcelos en WordPress.` : ''}` },
      ...(otras.length ? [{ etiqueta: 'Mira también', antes: null, despues: otras.join('\n') }] : []),
      { etiqueta: 'Título', antes: p.titulo, despues: titulo },
      { etiqueta: 'Dirección', antes: ruta(url), despues: `${padre ? ruta(padre.url).replace(/\/*$/, '/') : '/'}${slug}/` },
      ...partes.map((x) => ({ etiqueta: x.etiqueta, antes: x.antes.join('\n\n'), despues: x.despues.join('\n\n') })),
      ...(google.titulo ? [{ etiqueta: 'Título en Google', antes: p.meta.titulo, despues: google.titulo }] : []),
      ...(google.descripcion ? [{ etiqueta: 'Descripción en Google', antes: p.meta.descripcion, despues: google.descripcion }] : [])
    ];
    return { tipo: 'cambiar', peticiones, vista, dudoso: duda ?? null, espera: { titulo, textos: cuerpo.map((x) => sinMarcas(de_(x.id)!).slice(0, 80)), google } };
  },
  comprobar: SIN_PAGINA,
  borrador: borradorBien
};
