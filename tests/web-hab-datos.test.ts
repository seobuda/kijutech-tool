// Datos para Google: del negocio, de un servicio y de un producto. Sin IA.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db/drizzle';
import { clientLocations, clients } from '@/lib/db/schema';
import { enLaPagina } from '@/lib/web/habilidades/comun/jsonld';
import { precios } from '@/lib/web/habilidades/datos_estructurados/producto/habilidad';
import { banco, O, relleno } from './web-hab-banco';
import { planDe, visto } from './web-hab-plan';

const b = banco('webhab-datos-test');
let clientId: string;
beforeAll(async () => {
  await b.montar();
  clientId = (await db.insert(clients).values({ tenantId: b.tenantId, name: 'Reformas Ejemplo', area: 'Reus' }).returning())[0].id;
  await db.insert(clientLocations).values({ tenantId: b.tenantId, clientId, name: 'Tienda', address: 'Calle Mayor 5', postalCode: '43201', city: 'Reus', phone: '977 12 34 56', isPrimary: true });
});
afterAll(b.limpiar);
beforeEach(b.otraWeb);

const conocido = JSON.stringify(['Reformas Ejemplo', null, null, 'Reus', null, ['Tienda, Calle Mayor 5, 43201, Reus, 977 12 34 56']]);
const NEGOCIO = { '@type': 'LocalBusiness', '@id': `${O}/#organizacion`, name: 'Reformas Ejemplo', url: `${O}/`, telephone: '+34977123456', address: { '@type': 'PostalAddress', streetAddress: 'Calle Mayor 5', addressLocality: 'Reus', postalCode: '43201' } };
const WEB = { '@type': 'WebSite', '@id': `${O}/#web`, name: 'Reformas Ejemplo', url: `${O}/` };
const pide = (n: Record<string, unknown> = NEGOCIO) => ({ pages: [{ url: `${O}/`, jsonld: { '@context': 'https://schema.org', '@graph': [n, WEB] } }] });
const otroPlugin = (...nodos: Record<string, unknown>[]) => { b.web.pinta = (_, html) => ({ status: 200, html: html.replace('</head>', `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': nodos })}</script></head>`) }); };
const portada = () => b.web.pagina('/', [relleno]);

describe('datos del negocio', () => {
  it('los pone en la portada, se ven y se deshace sin dejar rastro', async () => {
    portada();
    const antes = b.web.html('/');
    const r = await b.prepara('negocio', pide(), clientId);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado' }] });
    expect(b.web.escrituras).toBe(0);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(enLaPagina(b.web.html('/'), `${O}/`).suyos.map((n) => n.name)).toEqual(['Reformas Ejemplo', 'Reformas Ejemplo']);
    expect(await planDe(b.web, 'negocio', pide(), { conocido })).toMatchObject({ tipo: 'ya' });
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/')).toBe(antes);
  });
  it('no repite los de otro plugin, y dice qué le falta', async () => {
    portada();
    otroPlugin(NEGOCIO);
    expect(await planDe(b.web, 'negocio', pide(), { conocido })).toMatchObject({ tipo: 'ya' });
    otroPlugin({ '@type': 'Organization', name: 'Reformas Ejemplo', url: `${O}/` });
    expect(await planDe(b.web, 'negocio', pide(), { conocido })).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('la calle, la población y el teléfono') });
    otroPlugin({ ...NEGOCIO, telephone: '977 99 99 99' });
    expect(await planDe(b.web, 'negocio', pide(), { conocido })).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('no coincide el teléfono') });
    // El nombre de la web lo pone Yoast: ese no se repite.
    otroPlugin(WEB, { '@type': 'Article', author: { '@type': 'Organization', name: 'Otra' } });
    const p = await planDe(b.web, 'negocio', pide(), { conocido });
    expect(p).toMatchObject({ tipo: 'cambiar', espera: { nodos: [{ '@type': 'LocalBusiness' }] } });
  });
  it('dice qué falta, no pone valoraciones ni datos que no son los de la ficha', async () => {
    portada();
    expect(await planDe(b.web, 'negocio', pide({ ...NEGOCIO, telephone: undefined, address: {} }), { conocido })).toMatchObject({ tipo: 'manual', motivo: 'En la ficha del cliente falta la calle, la población y el teléfono. Si no tiene local, cambia allí su tipo a «Empresa sin atención al público».' });
    expect(await planDe(b.web, 'negocio', pide({ ...NEGOCIO, aggregateRating: { ratingValue: 5 } }), { conocido })).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('valoraciones') });
    expect(await planDe(b.web, 'negocio', pide({ ...NEGOCIO, telephone: '+34600000000' }), { conocido })).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('No coincide') });
    expect(await planDe(b.web, 'negocio', { pages: [{ url: `${O}/`, jsonld: 'roto' }] }, { conocido })).toMatchObject({ tipo: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
});

describe('datos de un servicio', () => {
  const input = { pages: [{ url: `${O}/banos/`, negocio: NEGOCIO, zona: 'Reus' }] };
  it('salen de la página y de la ficha; se une al negocio que ya está puesto y se deshace', async () => {
    b.web.pagina('/banos/', [{ tipo: 'h1', html: 'Reformas de baños' }, relleno]);
    otroPlugin(NEGOCIO);
    const antes = b.web.html('/banos/');
    const r = await b.prepara('servicio', input, clientId);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.paginas.get('/banos/')!.datos).toMatchObject({ '@type': 'Service', name: 'Reformas de baños', areaServed: 'Reus', provider: { '@id': `${O}/#organizacion` } });
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/banos/')).toBe(antes);
  });
  it('no actúa si ya está, si no es un servicio o si el dato no es de la ficha', async () => {
    b.web.pagina('/banos/', [{ tipo: 'h1', html: 'Reformas de baños' }, relleno]);
    b.web.pagina('/contacto/', [{ tipo: 'h1', html: 'Contacto' }, relleno]);
    expect(await planDe(b.web, 'servicio', { pages: [{ url: `${O}/contacto/`, negocio: NEGOCIO }] }, { conocido })).toMatchObject({ tipo: 'omitir' });
    expect(await planDe(b.web, 'servicio', { pages: [{ url: `${O}/banos/`, negocio: { ...NEGOCIO, name: 'Otra empresa' } }] }, { conocido })).toMatchObject({ tipo: 'manual' });
    const zona = await planDe(b.web, 'servicio', { pages: [{ url: `${O}/banos/`, negocio: NEGOCIO, zona: 'Madrid' }] }, { conocido });
    expect(visto(zona)).not.toContain('Madrid');
    otroPlugin({ '@type': 'Service', name: 'Baños' });
    expect(await planDe(b.web, 'servicio', input, { conocido })).toMatchObject({ tipo: 'ya' });
  });
});

describe('datos de un producto', () => {
  const input = { pages: [{ url: `${O}/silla/` }] };
  it('lee los precios como se escriben aquí', () => {
    expect(precios('Antes 1.250,50 € y ahora 99€ (IVA de 21 %). Carrito 0,00 €')).toEqual(['1250.50', '99.00']);
  });
  it('pone el nombre y el precio que se ven, y se deshace', async () => {
    b.web.pagina('/silla/', [{ tipo: 'h1', html: 'Silla de roble' }, '<span>129,90</span>&nbsp;<span>€</span>', 'En stock', relleno]);
    const antes = b.web.html('/silla/');
    const r = await b.prepara('producto', input);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    const d = b.web.paginas.get('/silla/')!.datos as Record<string, unknown>;
    expect(d).toMatchObject({ '@type': 'Product', name: 'Silla de roble', offers: { price: '129.90', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' } });
    expect(JSON.stringify(d)).not.toMatch(/rating|review/i);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/silla/')).toBe(antes);
  });
  it('si lo pone la tienda, si no hay precio o hay varios, no toca nada', async () => {
    b.web.pagina('/silla/', [{ tipo: 'h1', html: 'Silla de roble' }, relleno]);
    expect(await planDe(b.web, 'producto', input)).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('ningún precio') });
    b.web.paginas.get('/silla/')!.trozos.push({ tipo: 'p', html: 'Antes 150 €, ahora 129 €' });
    expect(await planDe(b.web, 'producto', input)).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('más de un precio') });
    otroPlugin({ '@type': 'Product', name: 'Silla' });
    expect(await planDe(b.web, 'producto', input)).toMatchObject({ tipo: 'ya' });
  });
});
