// Módulo Google Ads · prueba activa del formulario SIN envío (MED-18) y su huella (MED-16). Puro (sin base de datos ni
// red; pruebas en tests/ads-senales.test.ts). Diseño: docs/ads/DISENO-TECNICO-ADS.md §15.3.
//
// Se lee el HTML de la página de destino (lo descarga landing.ts con el rastreador del núcleo, como un visitante) y se
// busca: formularios <form> (destino, método y nombres de campos), formularios incrustados de proveedores conocidos
// (GoHighLevel, HubSpot, Typeform…: iframe o script) y enlaces de teléfono. NUNCA se envía nada: el envío real de un lead
// de prueba crea un contacto en el CRM del cliente (decisión 15 de Enric, línea roja). «Su punto de envío responde» se
// comprueba solo resolviendo el nombre del destino (DNS), sin pedirle nada (ver landing.ts).
import { createHash } from 'node:crypto';

export type FormStatus = 'con_formulario' | 'sin_formulario' | 'no_comprobable';
export type FormDetection = {
  status: FormStatus;
  fingerprint: string | null;
  summary: { forms: number; fields: number; providers: string[]; actionHosts: string[]; tel: boolean; note?: string };
};

/** Proveedores de formularios incrustados (iframe o script): host → nombre. */
export const FORM_PROVIDERS: [RegExp, string][] = [
  [/leadconnectorhq\.com|msgsndr\.com|gohighlevel\.com/i, 'GoHighLevel'],
  [/hsforms\.(com|net)|hubspot\.com\/forms|js\.hsforms/i, 'HubSpot'],
  [/typeform\.com/i, 'Typeform'],
  [/jotform\.(com|eu)/i, 'Jotform'],
  [/calendly\.com/i, 'Calendly'],
  [/docs\.google\.com\/forms|forms\.gle/i, 'Google Forms'],
  [/tally\.so/i, 'Tally'],
  [/formstack\.com/i, 'Formstack'],
  [/cognitoforms\.com/i, 'Cognito Forms'],
  [/paperform\.co/i, 'Paperform'],
  [/zohopublic\.(com|eu)|forms\.zoho/i, 'Zoho Forms'],
  [/acuityscheduling\.com/i, 'Acuity']
];

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : null;
};

function hostOf(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    return /^https?:$/.test(u.protocol) ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Formularios de una página HTML. Sin HTML (o sin <body>/<html>) → «no comprobable». */
export function detectForms(html: string | null | undefined, pageUrl: string): FormDetection {
  const empty = { forms: 0, fields: 0, providers: [] as string[], actionHosts: [] as string[], tel: false };
  if (!html || !/<(html|body|head)\b/i.test(html)) return { status: 'no_comprobable', fingerprint: null, summary: { ...empty, note: 'sin HTML que leer' } };
  // Fuera comentarios y bloques <noscript> (no los ve un visitante con JavaScript).
  const src = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<noscript\b[\s\S]*?<\/noscript>/gi, '');
  const parts: string[] = [];
  const actionHosts = new Set<string>();
  let fields = 0;
  const pageHost = hostOf(pageUrl, pageUrl);
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let forms = 0;
  for (let m = formRe.exec(src); m; m = formRe.exec(src)) {
    const open = `<form ${m[1]}>`;
    const body = m[2];
    const names: string[] = [];
    const fieldRe = /<(input|select|textarea)\b([^>]*)>/gi;
    let visible = 0;
    for (let f = fieldRe.exec(body); f; f = fieldRe.exec(body)) {
      const tag = `<x ${f[2]}>`;
      const type = (attr(tag, 'type') ?? (f[1].toLowerCase() === 'input' ? 'text' : f[1].toLowerCase())).toLowerCase();
      const name = attr(tag, 'name') ?? attr(tag, 'id') ?? '';
      if (/^(submit|button|reset|image)$/.test(type)) continue;
      if (type !== 'hidden') visible++;
      names.push(`${type}:${name.slice(0, 40)}`);
    }
    // Un buscador (un solo campo «s», «q» o «search») no es un formulario de contacto.
    const isSearch = visible <= 1 && names.some((n) => /:(s|q|search|query|buscar)$/i.test(n));
    if (isSearch || visible === 0) continue;
    forms++;
    fields += visible;
    const action = attr(open, 'action') ?? '';
    const ah = action && !action.startsWith('#') && !/^javascript:/i.test(action) ? hostOf(action, pageUrl) : pageHost;
    if (ah) actionHosts.add(ah);
    parts.push(`form|${(attr(open, 'method') ?? 'get').toLowerCase()}|${ah ?? ''}|${names.sort().join(',')}`);
  }
  const providers = new Set<string>();
  const embedRe = /<(iframe|script)\b([^>]*)>/gi;
  for (let m = embedRe.exec(src); m; m = embedRe.exec(src)) {
    const s = attr(`<x ${m[2]}>`, 'src') ?? attr(`<x ${m[2]}>`, 'data-src') ?? '';
    if (!s) continue;
    const p = FORM_PROVIDERS.find(([re]) => re.test(s));
    if (!p) continue;
    providers.add(p[1]);
    const h = hostOf(s, pageUrl);
    if (h) actionHosts.add(h);
    parts.push(`embed|${p[1]}|${m[1].toLowerCase()}`);
  }
  // Formularios de WordPress que se pintan con JavaScript pero dejan su marca en el HTML.
  if (/class=["'][^"']*\b(wpcf7-form|gform_wrapper|elementor-form|wpforms-form|nf-form-cont|fluentform)\b/i.test(src)) {
    providers.add('WordPress');
    parts.push('embed|WordPress');
  }
  const tel = /href\s*=\s*["']tel:/i.test(src);
  const summary = { forms, fields, providers: [...providers].sort(), actionHosts: [...actionHosts].sort(), tel };
  if (!forms && !providers.size) return { status: 'sin_formulario', fingerprint: null, summary };
  const fingerprint = createHash('sha256').update([...new Set(parts)].sort().join('\n')).digest('hex');
  return { status: 'con_formulario', fingerprint, summary };
}

/** Separación mínima entre dos fallos del formulario que cuentan (un formulario que se pinta tarde no avisa a la primera). */
export const FORM_FAIL_GAP_MS = 60 * 60_000;
/** ¿Toca la prueba del formulario? Una vez al día; si la última falló (sin formulario o destino sin resolver), cada hora. */
export function formCheckDue(last: { formCheckedAt: Date | null; formFailures: number }, now: Date, gapMs = FORM_FAIL_GAP_MS): boolean {
  if (!last.formCheckedAt) return true;
  const age = now.getTime() - last.formCheckedAt.getTime();
  if (last.formFailures > 0) return age >= gapMs;
  return age >= 20 * 3_600_000;
}
