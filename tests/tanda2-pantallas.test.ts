// Tanda 2 de pantallas (10 dic 2026): aviso de Inicio tras una página sin permiso (H-03 b) y el historial de cambios de
// Google Ads en castellano. Pruebas puras y de código fuente: no tocan la base de datos ni la red. La redirección de
// requirePagePermission se prueba con usuarios reales en tests/seguridad.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sinPermisoMessage } from '@/app/(dashboard)/dashboard/_inicio/sin-permiso';
import { AvisoSinPermiso } from '@/app/(dashboard)/dashboard/_inicio/aviso-sin-permiso';
import { changeFieldsText, changeLabel, changeRowText, humanizeStoredChange } from '@/lib/ads/glossary';
import { regressionCause } from '@/lib/ads/audit-rules';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
// Identificadores de la API que no deben salir nunca en lo que se lee.
const API_ID = /[A-Z]{2,}_[A-Z_]+|\b[a-z]+_[a-z_]+\b|\b[a-z]+[A-Z][A-Za-z]*\b|\((update|create|remove)\)/;

describe('H-03 b: aviso de Inicio por falta de permiso', () => {
  it('un mensaje claro por cada nivel, con a quién pedirlo', () => {
    expect(sinPermisoMessage('admin')).toBe('No tienes permiso para abrir esa pantalla (hace falta nivel administración). Pídeselo a un administrador.');
    expect(sinPermisoMessage('edit')).toContain('nivel editor');
    expect(sinPermisoMessage('view')).toContain('nivel lector');
    expect(sinPermisoMessage('users')).toContain('gestión de usuarios');
  });
  it('sin parámetro o con un valor inventado no pinta nada (ni repite lo que venga en la dirección)', () => {
    expect(sinPermisoMessage(undefined)).toBeNull();
    expect(sinPermisoMessage('')).toBeNull();
    expect(sinPermisoMessage('<script>alert(1)</script>')).toBeNull();
    expect(sinPermisoMessage('toString')).toBeNull();
    expect(sinPermisoMessage('__proto__')).toBeNull();
    expect(sinPermisoMessage(['admin', 'users'])).toContain('administración');
  });
  it('el aviso se anuncia (role="status"), se puede cerrar y solo lleva el texto', () => {
    const html = renderToStaticMarkup(createElement(AvisoSinPermiso, { message: 'Texto de prueba' }));
    expect(html).toContain('role="status"');
    expect(html).toContain('Texto de prueba');
    expect(html).toMatch(/<button type="button"[^>]*aria-label="Cerrar el aviso"/);
  });
  it('Inicio lee sin_permiso y pinta el aviso encima de su portada', () => {
    const page = src('app/(dashboard)/dashboard/page.tsx');
    expect(page).toMatch(/sinPermisoMessage\(\(await searchParams\)\?\.sin_permiso\)/);
    expect(page).toMatch(/\{aviso && <AvisoSinPermiso message=\{aviso\} \/>\}/);
    // Sigue sin usar requirePagePermission (sería un bucle para un usuario sin rol).
    expect(page).not.toMatch(/requirePagePermission\(/);
  });
  it('requirePagePermission solo añade el nivel a la redirección (nada de la pantalla de origen)', () => {
    const fn = src('lib/auth/permissions.ts');
    expect(fn).toContain("redirect(res.error === 'No autenticado' ? '/sign-in' : `/dashboard?sin_permiso=${permission}`);");
  });
});

describe('Ads: historial de cambios en castellano (guion de Revisión, línea de tiempo y cambio propio)', () => {
  it('campos conocidos con su nombre; desconocidos contados, nunca el identificador', () => {
    expect(changeFieldsText(['amount_micros'])).toBe('presupuesto diario');
    expect(changeFieldsText(['campaign.status', 'name', 'weird_field', 'otherOne'])).toBe('estado; nombre; otros 2 ajustes');
    expect(changeFieldsText(['name', 'start_date', 'end_date', 'status', 'tracking_url_template'])).toBe('nombre; fecha de inicio; fecha de fin y 2 más');
    expect(changeFieldsText(['name', 'start_date', 'end_date', 'status'], 4)).toBe('nombre; fecha de inicio; fecha de fin; estado');
    expect(changeFieldsText(['maximize_conversions.target_cpa_micros', 'target_cpa.target_cpa_micros'])).toBe('CPA objetivo');
    expect(changeFieldsText([])).toBe('');
  });
  it('una fila entera: tipo, operación y campos', () => {
    expect(changeRowText('CAMPAIGN_BUDGET', 'UPDATE', ['amount_micros'])).toBe('Cambio en presupuesto (presupuesto diario)');
    expect(changeRowText('AD_GROUP_AD', 'CREATE', [])).toBe('Alta de anuncio');
    expect(changeRowText('CAMPAIGN', 'REMOVE', [])).toBe('Baja de campaña');
    expect(changeRowText('SHARED_SET', 'WEIRD', ['some_field'])).toBe('Cambio en otro elemento (otro ajuste)');
    expect(changeLabel(null, 'UPDATE')).toBe('Cambio en otro elemento');
    for (const t of [changeRowText('CAMPAIGN_BUDGET', 'UPDATE', ['amount_micros', 'delivery_method', 'x_y']), changeLabel('SHARED_CRITERION', 'REMOVE')]) expect(t).not.toMatch(API_ID);
  });
  it('sin participios que concordar: el sustantivo de la operación va delante', () => {
    for (const r of ['CAMPAIGN', 'CONVERSION_ACTION', 'BIDDING_STRATEGY', 'AD_GROUP_AD']) for (const o of ['CREATE', 'UPDATE', 'REMOVE']) expect(changeLabel(r, o)).toMatch(/^(Alta de|Cambio en|Baja de) /);
  });
  it('la causa de la auditoría nombra el tipo en castellano y con fecha corta', () => {
    const ch = { changeAt: new Date('2026-11-22T10:00:00Z'), userEmail: 'dueno@gmail.com', actorClass: 'cliente', clientType: null, resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', changedFields: ['amount_micros'] };
    const r = regressionCause(['1'], [ch], new Date('2026-11-20T00:00:00Z'));
    expect(r?.text).toBe('dueno@gmail.com hizo un cambio en presupuesto el 22 nov');
  });
  it('los textos ya guardados con el formato antiguo se traducen al pintarlos', () => {
    expect(humanizeStoredChange('CAMPAIGN_BUDGET de enric@kijutech.com')).toBe('presupuesto de enric@kijutech.com');
    expect(humanizeStoredChange('cliente@x.com cambió CAMPAIGN el 2026-11-20')).toBe('cliente@x.com cambió campaña el 2026-11-20');
    expect(humanizeStoredChange('Google cambió AD_GROUP_CRITERION el 2026-11-20')).toBe('Google cambió palabra clave o segmentación del grupo el 2026-11-20');
    // Lo que no es un tipo conocido no se toca (ni siglas como CPA o ROAS, ni otros textos con guion bajo).
    expect(humanizeStoredChange('herramienta:abc · CPA y ROAS · SIM_X')).toBe('herramienta:abc · CPA y ROAS · SIM_X');
    expect(humanizeStoredChange('Cambio en campaña por x el 8 dic')).toBe('Cambio en campaña por x el 8 dic');
  });
  it('Planificación y la auditoría pasan esos textos por humanizeStoredChange', () => {
    expect(src('app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-section.tsx')).toContain('Cambio detectado en Google Ads · {humanizeStoredChange(i.appliedEvent)}.');
    expect(src('app/(dashboard)/dashboard/ads/cuentas/[accountId]/audit-section.tsx')).toContain('{i.regressionCause ? humanizeStoredChange(i.regressionCause) : null}');
  });
  it('los sitios que pintaban la API usan el glosario', () => {
    expect(src('lib/ads/revision-views.ts')).toMatch(/text: `\$\{changeRowText\(c\.resourceType, c\.operation, c\.changedFields\)\}/);
    expect(src('app/(dashboard)/dashboard/ads/cuentas/[accountId]/revision-view.tsx')).toContain('{changeFieldsText(c.fields, 4)}');
    expect(src('lib/ads/finding-rules.ts')).toMatch(/hizo un cambio que puede explicarlo: \$\{what\.charAt\(0\)\.toLowerCase\(\)\}/);
    expect(src('lib/ads/diagnosis.ts')).toMatch(/Historial: \$\{changeRowText\(c\.resourceType, c\.operation, c\.changedFields, 4\)\}/);
    expect(src('lib/ads/plan.ts')).toContain("const appliedAt = it.response === 'hecho' ? it.respondedAt : null;");
    expect(src('lib/ads/pause-proposals.ts')).toContain('${esc(changeLabel(c.resourceType, c.operation))}');
  });
  it('ningún texto compuesto pinta resourceType o changedFields en crudo', () => {
    for (const f of ['lib/ads/revision-views.ts', 'lib/ads/finding-rules.ts', 'lib/ads/audit-rules.ts', 'lib/ads/diagnosis.ts', 'lib/ads/plan.ts', 'lib/ads/pause-proposals.ts']) {
      const code = src(f);
      expect(code, f).not.toMatch(/\$\{[\w.]*resourceType( \?\?[^}]*)?\}/);
      expect(code, f).not.toMatch(/changedFields(\.slice\([^)]*\))?\.join\(', '\)/);
    }
  });
});
