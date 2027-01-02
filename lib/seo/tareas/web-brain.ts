// SEO · de lo que encuentra el diagnóstico de la web (lib/web/diagnostico) a lo que necesita cada habilidad de Brain. PURO.
import { esRotuloComentarios } from '@/lib/core/h1';
import { titulosConColetilla } from '@/lib/seo/plan/rules';

export type HalladoWeb = { kind: string; url: string | null; evidence: unknown; status?: string };
export const DE_WEB = new Set(['telefono', 'llamada', 'imagen_principal', 'nombres', 'pie', 'actualizar', 'imagenes', 'contacto', 'menu', 'migas', 'medir_contactos', 'boton_contacto', 'coletilla', 'comentarios', 'categoria', 'ficha_producto', 'agotados', 'hreflang']);
const MAX = 200;

/** `vivas`: las páginas del último rastreo que contestan bien. */
export function encargoDeWeb(receta: string, hs: HalladoWeb[], vivas: string[] = []): { input: Record<string, unknown>; paginas: number } | null {
  const de = (kind: string) => hs.filter((h) => h.kind === kind).map((h) => ({ url: h.url, e: (h.evidence ?? {}) as Record<string, unknown> }));
  const lista = (v: unknown) => (Array.isArray(v) ? v : []);
  const conUrl = (xs: { url: string | null; e: Record<string, unknown> }[], mas: (e: Record<string, unknown>) => Record<string, unknown> = () => ({})) => xs.flatMap((x) => (x.url ? [{ url: x.url, ...mas(x.e) }] : [])).slice(0, MAX);
  // La cabecera y el pie no son otra página: el botón tiene que decir las mismas que el título de la tarea.
  const sale = (pages: unknown[], otra: Record<string, unknown> | null = null) => (pages.length || otra ? { input: { ...(pages.length ? { pages } : {}), ...(otra ?? {}) }, paginas: pages.length || 1 } : null);
  if (receta === 'telefono') {
    const xs = de('web.telefono_sin_enlace');
    const comun = xs.find((x) => !x.url);
    return sale(conUrl(xs, (e) => ({ telefonos: lista(e.telefonos) })), comun ? { plantilla: { telefonos: lista(comun.e.telefonos) } } : null);
  }
  if (receta === 'llamada') return sale([...conUrl(de('web.sin_llamada')), ...conUrl(de('web.articulo_sin_llamada'), () => ({ medio: true }))].slice(0, MAX));
  // Las medidas que faltan las pone el tema: aligerarlas no lo arregla.
  if (receta === 'imagenes') return sale(conUrl(de('seo.images_heavy')));
  if (receta === 'imagen_principal') return sale(conUrl(de('web.imagen_principal_tarde'), (e) => ({ imagen: e.imagen })));
  if (receta === 'nombres') { const xs = de('web.boton_sin_nombre'); return sale(conUrl(xs), xs.some((x) => !x.url) ? { plantilla: true } : null); }
  if (receta === 'contacto') {
    // El nombre y la dirección se escriben de muchas formas: esos los cambia una persona.
    const x = de('seo.nap_phone_mismatch')[0]?.e;
    const [viejo, nuevo] = [x?.web, x?.ficha];
    return typeof viejo === 'string' && typeof nuevo === 'string' && vivas.length ? { input: { viejo, nuevo, pages: vivas.slice(0, MAX - 1).map((url) => ({ url })) }, paginas: 1 } : null;
  }
  if (receta === 'categoria') return sale(conUrl(de('web.categoria_sin_texto')));
  if (receta === 'ficha_producto') return sale(conUrl(de('web.producto_sin_texto')));
  // Las dos cosas las resuelve la misma: mira si hay existencias y pone el aviso o lo quita.
  if (receta === 'agotados') return sale([...new Set([...de('web.aviso_agotado_de_mas'), ...de('web.agotado_en_google')].flatMap((x) => x.url ?? []))].slice(0, MAX).map((url) => ({ url })));
  if (receta === 'menu') {
    const fuera = de('web.fuera_del_menu').flatMap((x) => lista(x.e.paginas)).map((url) => ({ url }));
    return fuera.length || de('web.menu_roto').length ? { input: { paginas: fuera }, paginas: 1 } : null;
  }
  // Se comprueba en una página interior: en la portada no salen.
  if (receta === 'migas') { const p = de('web.sin_migas')[0]?.e.pagina; return typeof p === 'string' ? { input: { url: p }, paginas: 1 } : null; }
  if (receta === 'medir_contactos') return de('web.contactos_sin_medir').length ? { input: {}, paginas: 1 } : null;
  // El número lo vuelve a comprobar la habilidad con la ficha del cliente.
  if (receta === 'boton_contacto') return de('web.sin_boton_contacto').length ? { input: {}, paginas: 1 } : null;
  if (receta === 'coletilla') {
    // La marca sale de todas; se trabaja en las que siguen mal, aunque solo quede una con su propio título.
    const abierta = new Set(hs.filter((h) => !h.status || h.status === 'abierto').map((h) => h.url));
    const x = titulosConColetilla(de('seo.title_long').map(({ url, e }) => ({ url, titulo: typeof e.title === 'string' ? e.title : null })));
    const quedan = x?.suyos.filter((s) => abierta.has(s.url)) ?? [];
    return x && quedan.length ? { input: { marca: x.marca, pages: quedan.map((s) => ({ url: s.url })) }, paginas: quedan.length } : null;
  }
  if (receta === 'comentarios') return sale(conUrl(de('seo.h1_multiple').filter((x) => lista(x.e.h1).some((t) => typeof t === 'string' && esRotuloComentarios(t)))));
  if (receta === 'hreflang') { const grupos = lista(de('web.idiomas_sin_unir')[0]?.e.grupos).slice(0, MAX); return grupos.length ? { input: { grupos }, paginas: grupos.reduce<number>((n, g) => n + lista((g as { idiomas?: unknown }).idiomas).length, 0) } : null; }
  if (receta === 'pie') return de('web.anio_antiguo').length ? { input: { pie: true }, paginas: 1 } : null;
  if (receta === 'actualizar') {
    // Los que tienen un fallo de seguridad, primero. Cada plugin, una sola vez.
    const abiertos = hs.filter((h) => h.kind === 'web.plugin_con_fallo' && (!h.status || h.status === 'abierto')).map((h) => ({ e: (h.evidence ?? {}) as Record<string, unknown> }));
    const graves = abiertos.map(({ e }) => ({ archivo: e.archivo, nombre: e.nombre, tiene: e.tiene, hay: e.hay, fallo: true, arregla: e.arregla }));
    const plugins = [...graves, ...lista(de('web.plugins_antiguos')[0]?.e.plugins).filter((p) => !graves.some((g) => g.archivo === (p as { archivo?: unknown }).archivo))];
    return plugins.length ? { input: { plugins }, paginas: plugins.length } : null;
  }
  return null;
}
