import { describe, expect, it } from 'vitest';
import {
  analyzeDns,
  cacheBust,
  checkChange,
  executorAllowed,
  mustAskHuman,
  normalizeDomain,
  patchAstroConfig,
  patchContentJson,
  patchKeystaticConfig,
  patchWrangler,
  repoNameFor,
  stylesheetUrls,
  zoneFor
} from '@/lib/web/rules';
import { TEMPLATE_FILES } from '@/lib/web/sim';
import { isApiDestination } from '@/lib/web/http';

describe('dominio y repositorio', () => {
  it('normaliza dominios y rechaza lo que no lo es', () => {
    expect(normalizeDomain('https://Fisio.Kijutech.com/landing')).toBe('fisio.kijutech.com');
    expect(normalizeDomain('kijutech.com.')).toBe('kijutech.com');
    for (const bad of ['', 'localhost', 'fisio..com', '-a.com', 'a.c', 'http://x', 'a b.com', 'xn--.com', '1.2.3.4']) expect(normalizeDomain(bad), bad).toBeNull();
  });

  it('elige la zona más larga de la cuenta y no adivina sin ella', () => {
    expect(zoneFor('fisio.kijutech.com', ['kijutech.com', 'otra.es'])).toBe('kijutech.com');
    expect(zoneFor('a.b.ejemplo.com.es', ['com.es', 'ejemplo.com.es'])).toBe('ejemplo.com.es');
    expect(zoneFor('fisio.kijutech.com', ['otra.es'])).toBeNull();
    expect(zoneFor('nokijutech.com', ['kijutech.com'])).toBeNull();
  });

  it('nombre del repo y del Worker a partir del dominio', () => {
    expect(repoNameFor('fisio.kijutech.com')).toBe('web-fisio-kijutech-com');
    expect(repoNameFor(`${'a'.repeat(70)}.com`).length).toBeLessThanOrEqual(63);
  });

  it('las APIs con token solo van a sus orígenes exactos', () => {
    expect(isApiDestination('https://api.github.com/user')).toBe(true);
    expect(isApiDestination('https://api.cloudflare.com/client/v4/zones')).toBe(true);
    expect(isApiDestination('https://api.github.com.evil.com/user')).toBe(false);
    expect(isApiDestination('https://api.cloudflare.com/other')).toBe(false);
  });
});

describe('DNS: nunca romper lo que hay', () => {
  it('nombre libre con correo en la zona: se puede, y el correo consta sin tocarse', () => {
    const r = analyzeDns('fisio.kijutech.com', [
      { type: 'A', name: 'kijutech.com', content: '192.0.2.1' },
      { type: 'MX', name: 'kijutech.com', content: 'smtp.google.com' },
      { type: 'TXT', name: 'kijutech.com', content: 'v=spf1 include:_spf.google.com ~all' },
      { type: 'TXT', name: '_dmarc.kijutech.com', content: 'v=DMARC1; p=none' }
    ]);
    expect(r.ok).toBe(true);
    expect(r.mail).toHaveLength(3);
    expect(r.warnings).toEqual([]);
  });

  it('un A, AAAA, CNAME o NS en el nombre exacto bloquea (hoy sirve otra cosa)', () => {
    for (const type of ['A', 'AAAA', 'CNAME', 'NS']) {
      const r = analyzeDns('www.cliente.es', [{ type, name: 'www.cliente.es', content: 'x' }]);
      expect(r.ok, type).toBe(false);
      expect(r.blockers[0]).toMatch(/No se borra nada|delegado/);
    }
  });

  it('correo en el mismo nombre: se puede, con aviso', () => {
    const r = analyzeDns('cliente.es', [
      { type: 'MX', name: 'cliente.es', content: 'mx.cliente.es' },
      { type: 'TXT', name: 'cliente.es', content: '"v=spf1 mx ~all"' }
    ]);
    expect(r.ok).toBe(true);
    expect(r.warnings[0]).toMatch(/correo/);
  });
});

describe('archivos de la plantilla', () => {
  it('cambia el repo de Keystatic, la marca, el dominio y el Worker sin tocar lo demás', () => {
    const k = patchKeystaticConfig(TEMPLATE_FILES['keystatic.config.ts'], 'seobuda/web-fisio-kijutech-com', "Fisio O'Neil");
    expect(k.changed).toBe(true);
    expect(k.out).toContain("repo: 'seobuda/web-fisio-kijutech-com'");
    expect(k.out).toContain("brand: { name: 'Fisio ONeil' }");
    expect(k.out).toContain("kind: 'github'");
    const a = patchAstroConfig(TEMPLATE_FILES['astro.config.mjs'], 'fisio.kijutech.com');
    expect(a.out).toContain("site: 'https://fisio.kijutech.com'");
    const w = patchWrangler(TEMPLATE_FILES['wrangler.jsonc'], 'web-fisio-kijutech-com', 'fisio.kijutech.com');
    expect(w.out).toContain('"name": "web-fisio-kijutech-com"');
    expect(w.out).toContain('"routes": [{ "pattern": "fisio.kijutech.com", "custom_domain": true }]');
    expect(w.out).toContain('"keep_vars": true');
    expect(w.out).toContain('// Dominio propio');
  });

  it('wrangler sin routes: se añaden', () => {
    const w = patchWrangler('{\n  "name": "x"\n}\n', 'y', 'y.es');
    expect(w.out).toContain('"routes": [{ "pattern": "y.es", "custom_domain": true }]');
  });

  it('textos base: solo los campos que vienen, con tope de longitud', () => {
    const s = patchContentJson(TEMPLATE_FILES['src/content/settings.json'], { siteName: 'Fisio Sabadell', tagline: undefined, email: '  ' });
    const data = JSON.parse(s.out);
    expect(data).toEqual({ siteName: 'Fisio Sabadell', tagline: 'Agencia digital', email: 'hola@kijutech.com' });
    expect(patchContentJson('no es json', { a: 'b' })).toEqual({ out: 'no es json', changed: false });
  });
});

describe('autonomía: webs de clientes siempre con aprobación', () => {
  it('cliente: siempre pregunta, y el agente solo no puede ejecutar', () => {
    expect(mustAskHuman('cliente')).toBe(true);
    expect(executorAllowed('cliente', 'Agente (desarrollador_web)')).toBe(false);
    expect(executorAllowed('cliente', 'Enric', null, { kind: 'persona', userId: 1, clickupUserId: null })).toBe(true);
    expect(executorAllowed('cliente', 'Enric')).toBe(false); // tanda 2: sin decidedBy del núcleo, no basta el nombre
  });
  it('propia: manda el ajuste de autonomía', () => {
    expect(mustAskHuman('propia')).toBe(false);
    expect(executorAllowed('propia', 'Agente (desarrollador_web)')).toBe(true);
  });
});

describe('verificación del cambio sin navegador', () => {
  const html = '<html><head><link rel="stylesheet" href="/wp-content/style.css?ver=2"><script>var t="Pide cita"</script></head><body><h1>Fisioterapia <strong>deportiva</strong> en Sabadell</h1></body></html>';

  it('texto nuevo presente y viejo ausente, comparando texto visible (no HTML ni scripts)', () => {
    expect(checkChange(html, [{ antes: 'Fisioterapia en Sabadell', despues: 'Fisioterapia deportiva en Sabadell' }]).ok).toBe(true);
    const stale = checkChange(html, [{ antes: 'Fisioterapia deportiva en Sabadell', despues: 'Fisio nueva' }]);
    expect(stale.ok).toBe(false);
    expect(stale.problems.join(' ')).toMatch(/No aparece|Sigue apareciendo/);
    // Lo que solo está dentro de un script no cuenta como visible.
    expect(checkChange(html, [{ antes: 'x', despues: 'Pide cita' }]).ok).toBe(false);
  });

  it('extrae las hojas de estilo y añade el parámetro anticaché', () => {
    expect(stylesheetUrls(html, 'https://fisio.example.com/servicios/')).toEqual(['https://fisio.example.com/wp-content/style.css?ver=2']);
    expect(cacheBust('https://a.es/p?x=1', 5)).toBe('https://a.es/p?x=1&kiju_verify=5');
  });
});
