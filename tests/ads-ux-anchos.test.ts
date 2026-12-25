// Google Ads · un solo ancho de página (25 dic 2026). La cabecera de la cuenta medía 1.240 px y unas 21 pantallas, 1.400 con otro margen:
// al cambiar de pestaña, el contenido no quedaba alineado. El ancho vive en app/(dashboard)/dashboard/ads/_ui/ancho.ts y aquí se impide que
// una pantalla vuelva a traer el suyo. Lee el código (sin comentarios) y pinta los dos contenedores. Sin base de datos.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ANCHO_ADS, LECTURA_ADS } from '@/app/(dashboard)/dashboard/ads/_ui/ancho';
import { PaginaAds } from '@/app/(dashboard)/dashboard/ads/_ui/pagina';
import { Pantalla } from '@/app/(dashboard)/dashboard/ads/_ui/v2';

const REGLA = 'Usa `Pantalla` (_ui/v2.tsx) o `PaginaAds` (_ui/pagina.tsx); si se lee mejor estrecha, con `lectura`. El ancho solo se cambia en _ui/ancho.ts.';
const ADS = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads');
const ANCHO = '_ui/ancho.ts';

const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
function lista(dir = ''): string[] {
  return readdirSync(join(ADS, dir), { withFileTypes: true }).flatMap((e) => {
    const f = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? lista(f) : /\.tsx?$/.test(e.name) ? [f] : [];
  });
}
const ARCHIVOS = lista().map((file) => ({ file, src: sinComentarios(readFileSync(join(ADS, file), 'utf8')) }));
const uno = (file: string) => ARCHIVOS.find((a) => a.file === file)!.src;
const casos = (src: string, re: RegExp) => [...src.matchAll(re)].map((m) => m[0].replace(/\s+/g, ' ').slice(0, 160));

const ANCHA = /max-w-(?:\[[^\]]+\]|\(|[2-7]xl\b|screen|full\b|none\b)|\bcontainer\b/;
/** El contenedor general de la plataforma: es más ancho que la cabecera de Ads. */
const contenedorGeneral = (src: string) => casos(src, /\bPageContainer\b/g);
/** Bloque centrado con un ancho de página. Una tarjeta pequeña centrada (`max-w-md`) no lo es. */
const centradoPropio = (src: string) => casos(src, /<[a-z][\w.]*\b[^<>]*\bmx-auto\b[^<>]*>/g).filter((t) => ANCHA.test(t));
/** Medida de página escrita a mano: 900 px o más. */
const medidaFija = (src: string) => casos(src, /\bmax-w-\[\d+px\]/g).filter((m) => Number(m.match(/\d+/)![0]) >= 900);
/** `Pantalla` o `PaginaAds` con el ancho o el margen lateral cambiados desde fuera. */
const contenedorRetocado = (src: string) => casos(src, /<(?:Pantalla|PaginaAds)\b[^<>]*>/g).filter((t) => /(?:max-w|min-w|\bw|\bp|px|pl|pr|mx|ml|mr)-/.test(t));

const REGLAS: [string, (src: string) => string[]][] = [
  ['no usa el PageContainer general', contenedorGeneral],
  ['no centra un bloque con ancho de página propio', centradoPropio],
  ['no escribe a mano una medida de página', medidaFija],
  ['no cambia el ancho ni el margen del contenedor', contenedorRetocado]
];

describe('Google Ads · un solo ancho de página', () => {
  it.each(REGLAS)('ninguna pantalla se lo salta: %s', (_r, detecta) => {
    const mal = ARCHIVOS.filter(({ file }) => file !== ANCHO).flatMap(({ file, src }) => detecta(src).map((h) => `${file}: ${h}`));
    expect(mal, REGLA).toEqual([]);
  });

  it('toda página, carga y error se pinta dentro de un contenedor del módulo', () => {
    // La pantalla que delega en otro archivo cuenta por ese archivo.
    const DELEGA: Record<string, string> = {
      'cuentas/[accountId]/informe/page.tsx': 'cuentas/[accountId]/informe/pantalla.tsx',
      'cuentas/[accountId]/tecnicas/page.tsx': 'cuentas/[accountId]/planificacion/page.tsx'
    };
    const paginas = ARCHIVOS.filter(({ file }) => /(^|\/)(page|loading|error|not-found)\.tsx$/.test(file));
    expect(paginas.length).toBeGreaterThan(30);
    const sin = paginas.filter(({ file }) => !/<(?:Pantalla|PaginaAds)\b/.test(uno(DELEGA[file] ?? file))).map((p) => p.file);
    expect(sin, REGLA).toEqual([]);
  });

  it('la cabecera y el marco de la cuenta usan la misma constante', () => {
    expect(casos(uno('_navigation/nav-shell.tsx'), /className=\{[^}]*\bANCHO_ADS\b/g)).toHaveLength(1);
    expect(casos(uno('cuentas/[accountId]/layout.tsx'), /className=\{[^}]*\bANCHO_ADS\b/g)).toHaveLength(2);
  });

  it.each([['Pantalla', Pantalla], ['PaginaAds', PaginaAds]] as const)('%s pinta el ancho común, y la lectura estrecha va a la izquierda', (_n, C) => {
    const clases = (lectura: boolean) =>
      [...renderToStaticMarkup(createElement(C, { lectura, className: 'space-y-4', children: 'x' })).matchAll(/class="([^"]*)"/g)].map((m) => m[1].split(' '));
    const [normal, ...resto] = clases(false);
    expect(resto).toEqual([]);
    expect(normal).toEqual(expect.arrayContaining([...ANCHO_ADS.split(' '), 'space-y-4']));
    const [marco, dentro] = clases(true);
    expect(marco).toEqual(expect.arrayContaining(ANCHO_ADS.split(' ')));
    expect(dentro).toEqual(expect.arrayContaining([LECTURA_ADS, 'space-y-4']));
    expect(dentro).not.toContain('mx-auto');
  });

  it('una página montada dentro de otra no repite el margen (el lote en Búsquedas)', () => {
    expect(renderToStaticMarkup(createElement(PaginaAds, { dentro: true, className: 'space-y-3', children: 'x' }))).toBe('<div class="space-y-3">x</div>');
    expect(uno('cuentas/[accountId]/terminos/page.tsx')).toContain('<PaginaAds dentro={dentro}');
  });

  it('los detectores señalan lo que había antes y dejan pasar lo que vale', () => {
    expect(contenedorGeneral("import { EmptyState, PageContainer } from '@/components/ui/page';")).toHaveLength(1);
    expect(centradoPropio('<section className="mx-auto max-w-4xl space-y-3 p-4">')).toHaveLength(1);
    expect(centradoPropio('<div className="mx-auto w-full max-w-[1240px] px-4 lg:px-10">')).toHaveLength(1);
    expect(medidaFija("<Pantalla className={x ? undefined : 'max-w-[1400px]'}>")).toHaveLength(1);
    expect(contenedorRetocado('<Pantalla className="max-w-[1020px]">')).toHaveLength(1);
    expect(contenedorRetocado('<PaginaAds className="space-y-4 lg:px-8">')).toHaveLength(1);
    for (const bien of ['<PaginaAds className="space-y-4">', '<Pantalla lectura>', '<div className="mx-auto flex max-w-md flex-col">', '<p className="max-w-3xl">', '<table className="min-w-[1840px]">'])
      for (const [, detecta] of REGLAS) expect(detecta(bien), bien).toEqual([]);
  });
});
