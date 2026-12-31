import { describe, expect, it } from 'vitest';
import { soloCuerpo } from '@/lib/web/habilidades/comun/vista';

describe('soloCuerpo', () => {
  it('quita la cabecera y el pie de la web, no los de un artículo', () => {
    const html = '<header class="a"><p>uno</p></header><main><article><header class="entry-header"><h1>dos</h1></header><p>tres</p><footer>cuatro</footer></article></main><footer><p>cinco</p></footer>';
    const r = soloCuerpo(html);
    for (const x of ['dos', 'tres', 'cuatro']) expect(r).toContain(x);
    for (const x of ['uno', 'cinco']) expect(r).not.toContain(x);
  });
  it('sin cabecera ni pie se queda igual', () => expect(soloCuerpo('<div>hola</div>')).toBe('<div>hola</div>'));
});
