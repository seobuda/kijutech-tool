import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import config from '@/next.config';
import PublicLayout from '@/app/(legal)/layout';
import Brain from '@/app/(legal)/brain/page';
import Privacidad from '@/app/(legal)/privacidad/page';
import Condiciones from '@/app/(legal)/condiciones/page';
import { Login } from '@/app/(login)/login';

describe('Páginas públicas de Brain', () => {
  it.each([Brain, Privacidad, Condiciones])('muestra información sin obtener una sesión: %s', Page => {
    const html = renderToStaticMarkup(createElement(PublicLayout, { children: createElement(Page) }));
    expect(html).toContain('Google Ads');
    expect(html).not.toContain('<form');
    expect(html).toMatch(/<footer[\s\S]*href="\/privacidad"[\s\S]*href="\/condiciones"[\s\S]*<\/footer>/);
    if (Page !== Brain) expect(html).toContain('mailto:hola@kijutech.com');
  });

  it('el acceso enlaza las dos páginas legales', () => {
    const html = renderToStaticMarkup(createElement(Login));
    expect(html).toContain('href="/privacidad"');
    expect(html).toContain('href="/condiciones"');
  });

  it('el registro sigue cerrado', async () => {
    const redirects = await config.redirects!();
    for (const source of ['/register','/sign-up','/login']) {
      expect(redirects).toContainEqual({ source, destination: '/sign-in', permanent: false });
    }
  });
});
import HomePage from '@/app/(dashboard)/page';

it('la raíz muestra Brain sin redirigir y separa los ejemplos, lo actual y lo previsto', () => {
  const html = renderToStaticMarkup(createElement(HomePage));
  for (const text of ['Google Ads', 'Google OAuth', 'Datos ficticios', 'En desarrollo', 'usuarios autorizados', 'mailto:hola@kijutech.com']) expect(html).toContain(text);
  for (const path of ['/sign-in','/privacidad','/condiciones','/brain']) expect(html).toContain('href="'+path+'"');
  expect(html).not.toContain('/sign-up');
  expect(html).not.toContain('<form');
  for (const [,anchor] of html.matchAll(/href="#([^"]+)"/g)) expect(html).toContain('id="'+anchor+'"');
});
