// Lo que Brain está aprendiendo no se ofrece en la web de un cliente, esté conectada o no.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { HABILIDADES } from '@/lib/web/habilidades/indice';
import { disponible } from '@/lib/web/runs/register';
import { banco } from './web-hab-banco';

const b = banco('webhab-prueba-test');
beforeAll(b.montar);
afterAll(b.limpiar);
const NUEVAS = ['cadenas', 'canonical', 'indexacion', 'soft404', 'salientes', 'anclas', 'menu', 'migas', 'hreflang', 'medir_contactos', 'categoria', 'ficha_producto'];
const mira = (recipe: string, webUrl = 'https://ejemplo.test') => disponible(b.tenantId, { projectId: '11111111-1111-4111-8111-111111111111', clientId: null, webUrl, recipe });
const pon = (v: Partial<typeof webSites.$inferInsert>) => db.update(webSites).set(v).where(eq(webSites.id, b.site.id));

describe('habilidades en prueba', () => {
  it('nacen en prueba y de estreno', () => {
    expect(HABILIDADES.filter((h) => NUEVAS.includes(h.key)).map((h) => [h.fase, h.estreno])).toEqual(NUEVAS.map(() => ['en_prueba', true]));
  });
  it.each(NUEVAS)('%s: en un cliente, a mano; en una web de pruebas, sí', async (key) => {
    await pon({ testSite: false, checkedAt: new Date(), env: { capacidades: ['enlace.editar', 'meta', 'texto.sustituir', 'redireccion.crear', 'contenido.estado', 'copia.crear', 'menu.anadir', 'menu.editar', 'migas.poner', 'hreflang', 'medicion.contactos', 'termino.campos', 'producto.campos'] } });
    expect(await mira(key)).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    await pon({ connectorSecret: null, checkedAt: null });
    expect(await mira(key)).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    expect(await mira(key, 'https://sin-conectar.test')).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    await pon({ testSite: true, checkedAt: new Date(), connectorSecret: b.site.connectorSecret });
    expect(await mira(key)).toMatchObject({ ok: true, antes: true, pruebas: true });
  });
});
