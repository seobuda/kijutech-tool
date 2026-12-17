import { it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, client } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { inspectTestAccount } from '@/lib/ads/preview/test-account';

it('Google confirma dos cuentas de prueba activas con vínculo directo', async () => {
  const { ADS_TEST_MANAGER: manager, ADS_TEST_CUSTOMER: customer, ADS_TEST_TENANT: slug } = process.env;
  try {
    if (!slug || !manager || !customer) throw new Error('Faltan organización, gestor o cliente');
    const [scope] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slug));
    if (!scope) throw new Error('Organización desconocida');
    const ok = await inspectTestAccount(scope.id, manager, customer).catch(() => {
      throw new Error('Consulta fallida. Revisa la conexión y los permisos de lectura.');
    });
    if (!ok) throw new Error('Sin conexión válida o sin confirmación de ambas cuentas de prueba');
  } finally {
    await client.end();
  }
});
