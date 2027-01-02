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
const NUEVAS = ['bloque', 'mapa_sitio', 'restos', 'botones', 'al_dia', 'ocultar'];
// Hechas, miradas y deshechas en las webs de pruebas (docs/web/habilidades/ESTADO.md). Las tres primeras de cada web se ven antes.
const PROBADAS = ['traducir', 'seccion', 'cadenas', 'canonical', 'menu', 'migas', 'medir_contactos', 'imagenes', 'actualizar', 'nombres', 'recuperar', 'respuesta', 'unir', 'pagina_servicio', 'pagina_zona', 'aterrizaje',
  'salientes', 'llamada', 'telefono', 'negocio', 'producto', 'servicio', 'anclas', 'hreflang', 'contacto', 'equipo_casos', 'pie', 'imagen_principal', 'indexacion', 'soft404', 'categoria', 'ficha_producto', 'agotados', 'boton_contacto'];
const mira = (recipe: string, webUrl = 'https://ejemplo.test') => disponible(b.tenantId, { projectId: '11111111-1111-4111-8111-111111111111', clientId: null, webUrl, recipe });
const pon = (v: Partial<typeof webSites.$inferInsert>) => db.update(webSites).set(v).where(eq(webSites.id, b.site.id));

describe('habilidades en prueba', () => {
  it('nacen en prueba y de estreno', () => {
    expect(HABILIDADES.filter((h) => NUEVAS.includes(h.key)).map((h) => [h.fase, h.estreno])).toEqual(NUEVAS.map(() => ['en_prueba', true]));
  });
  it.each(PROBADAS)('%s: probada, sirve en un cliente, y se ve antes', async (key) => {
    const h = HABILIDADES.find((x) => x.key === key)!;
    await pon({ testSite: false, checkedAt: new Date(), connectorSecret: b.site.connectorSecret, env: { capacidades: [...h.necesita, 'copia.crear'] } });
    expect(await mira(key)).toMatchObject({ ok: true, antes: true });
  });
  it.each(NUEVAS)('%s: en un cliente, a mano; en una web de pruebas, sí', async (key) => {
    await pon({ testSite: false, checkedAt: new Date(), env: { capacidades: ['enlace.editar', 'meta', 'texto.sustituir', 'texto.borrar', 'redireccion.crear', 'contenido.estado', 'copia.crear', 'menu.anadir', 'menu.editar', 'migas.poner', 'hreflang', 'medicion.contactos', 'termino.campos', 'producto.campos', 'seccion.insertar', 'boton_fijo', 'seo.plantilla', 'comentarios.titulo', 'contenido.campos'] } });
    expect(await mira(key)).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    await pon({ connectorSecret: null, checkedAt: null });
    expect(await mira(key)).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    expect(await mira(key, 'https://sin-conectar.test')).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    await pon({ testSite: true, checkedAt: new Date(), connectorSecret: b.site.connectorSecret });
    expect(await mira(key)).toMatchObject({ ok: true, antes: true, pruebas: true });
  });
});
