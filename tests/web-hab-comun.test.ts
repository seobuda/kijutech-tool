// Lo que lee una persona cuando Brain no llega a una página: nunca un código del plugin.
import { expect, it } from 'vitest';
import { abrir } from '@/lib/web/habilidades/comun';
import type { Ctx } from '@/lib/web/habilidades/tipos';

const motivoDe = async (motivo: string | null) => {
  const http = async () => ({ status: 200, headers: {}, body: JSON.stringify({ resultados: [{ url: 'https://w.es/a/', objeto: null, motivo }] }) });
  const r = await abrir({ http, sitio: { origin: 'https://w.es', keyId: 'k', secret: 's'.repeat(43) } } as unknown as Ctx, 'https://w.es/a/');
  return 'plan' in r && r.plan.tipo === 'manual' ? r.plan.motivo : '';
};
it.each([['otra_web', 'otra web'], ['tipo_no_publico', 'no puede editar'], ['no_encontrada', 'No la encuentro'], ['kiju_codigo_nuevo', 'No la encuentro'], [null, 'No la encuentro']])('%s se cuenta en castellano', async (codigo, dice) => {
  const m = await motivoDe(codigo);
  expect(m).toContain(dice);
  expect(m).not.toMatch(/\w_\w/);
});
