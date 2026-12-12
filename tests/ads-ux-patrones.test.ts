// Product Architect · fase A (1 dic 2026): lo objetivo de la lista de control de docs/ads/PATRONES-UI-ADS.md, convertido en
// comprobación sobre el código de app/(dashboard)/dashboard/ads, y la definición del arquitecto y del auditor.
//  - Solo tokens de color (AP-11): cero colores fijos.
//  - Trinquetes (AP-02, AP-03, AP-08, AP-09): el recuento de hoy no puede subir. Si arreglas casos, baja el número aquí en
//    la misma rama. Si una pantalla nueva necesita uno más, no subas el número: usa la pieza común.
//  - Los dos agentes no pueden escribir (solo Read, Grep, Glob) y la skill cabe en su presupuesto (< 500 líneas).
// Lee el código fuente y afirma. Sin base de datos.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ADS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads');

function sources(dir = ADS): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (/\.(tsx|ts)$/.test(name)) out.push({ file: relative(ROOT, full).split(sep).join('/'), src: readFileSync(full, 'utf8') });
  }
  return out;
}

function count(re: RegExp, files = sources()): { total: number; where: string[] } {
  const where: string[] = [];
  let total = 0;
  for (const { file, src } of files) {
    const n = [...src.matchAll(re)].length;
    if (n) {
      total += n;
      where.push(`${file} (${n})`);
    }
  }
  return { total, where };
}

describe('Google Ads · patrones de interfaz que se pueden comprobar hoy', () => {
  it('solo tokens de color: ningún color fijo (hexadecimal, rgb/oklch suelto ni paleta de Tailwind) en las pantallas (AP-11)', () => {
    const palette =
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|divide|shadow|accent|caret)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?\b/g;
    const literal = /#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch)\(/g;
    const hits = [...count(palette).where, ...count(literal).where];
    expect(hits, 'usa los tokens de app/globals.css (bg-card, text-muted-foreground, bg-warning-soft…)').toEqual([]);
  });

  it('copias locales de «function Flash» no crecen (AP-02, hoy 15)', () => {
    const { total, where } = count(/\bfunction Flash\b/g);
    expect(total, `usa una pieza común; dónde: ${where.join(', ')}`).toBeLessThanOrEqual(15);
  });

  // Piloto PA-PRES-01 (1 dic 2026): de 25 a 12 (Resumen, Planificación y el aviso del objetivo provisional usan lib/ads/format.ts).
  it('formateadores locales (Intl, toLocale*, toFixed) no crecen: el formato va en lib/ads/format.ts (AP-03, hoy 12)', () => {
    const { total, where } = count(/new Intl\.(?:NumberFormat|DateTimeFormat)\b|\.toLocaleString\(|\.toLocaleDateString\(|\.toLocaleTimeString\(|\.toFixed\(/g);
    expect(total, `dónde: ${where.join(', ')}`).toBeLessThanOrEqual(12);
  });

  it('confirmaciones con la ventana del navegador no crecen: lo irreversible va con una confirmación propia (AP-08, hoy 31: tanda 2 del piloto, «Rehacer el lote» y «Rehacer» la planificación confirman en la página)', () => {
    const { total, where } = count(/\bconfirm\(/g);
    expect(total, `dónde: ${where.join(', ')}`).toBeLessThanOrEqual(31);
  });

  it('explicaciones en «title» sobre elementos HTML no crecen: usa Explain (AP-09, hoy 7)', () => {
    const { total, where } = count(/<[a-z][a-z0-9]*\b[^<>]*?\stitle=/g);
    expect(total, `dónde: ${where.join(', ')}`).toBeLessThanOrEqual(7);
  });

  it('ningún formateador local en cuentas/[accountId] (piloto, P14 y V4)', () => {
    const account = sources(join(ADS, 'cuentas', '[accountId]'));
    const { where } = count(/new Intl\.(?:NumberFormat|DateTimeFormat)\b|\.toLocaleString\(|\.toLocaleDateString\(|\.toLocaleTimeString\(|\.toFixed\(/g, account);
    // Única excepción: las coordenadas del trazo SVG de la gráfica diaria (no es una cifra que se lea).
    expect(where.filter((w) => w !== 'app/(dashboard)/dashboard/ads/cuentas/[accountId]/datos/datos-ui.tsx (2)')).toEqual([]);
  });
  it('ninguna clave interna en crudo en la ficha de cuenta: p.health, resourceType, operation (piloto, P14)', () => {
    const ficha = ['page.tsx', 'estado-view.tsx', 'revision-view.tsx', 'account-header.tsx'].map((f) => readFileSync(join(ADS, 'cuentas', '[accountId]', f), 'utf8')).join('\n');
    expect(ficha).not.toMatch(/\(\$\{p\.health\}\)|\{c\.resourceType\b|c\.operation\.toLowerCase\(\)/);
    expect(readFileSync(join(ROOT, 'lib', 'ads', 'account-header.ts'), 'utf8')).toContain('HEALTH_LABEL[p.health]');
  });
  it.todo('ninguna explicación solo en «title» en las pantallas de Ads (P17): cuando se arreglen los 7, este trinquete pasa a cero');
});

describe('Product Architect · definición de los agentes, la skill y la regla', () => {
  const frontmatter = (file: string): Record<string, string> => {
    const text = readFileSync(join(ROOT, file), 'utf8');
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    expect(m, `${file} sin frontmatter`).not.toBeNull();
    const out: Record<string, string> = {};
    for (const line of m![1].split(/\r?\n/)) {
      const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
      if (kv) out[kv[1]] = kv[2].trim();
    }
    return out;
  };

  it.each([
    ['.claude/agents/arquitecto-producto.md', 'arquitecto-producto', 'fable'],
    // 12 dic 2026: el auditor pasa a Fable (regla de Enric del 11 dic: lo que construye Opus lo audita otro modelo).
    ['.claude/agents/auditor-ux.md', 'auditor-ux', 'fable']
  ])('%s: solo lee (Read, Grep, Glob), modelo fijado y sin memoria propia', (file, name, model) => {
    const fm = frontmatter(file);
    expect(fm.name).toBe(name);
    expect(fm.model).toBe(model);
    expect(fm.description?.length ?? 0).toBeGreaterThan(80);
    const tools = (fm.tools ?? '').split(',').map((t) => t.trim()).filter(Boolean);
    expect(tools.length, 'sin «tools» el agente heredaría todas las herramientas').toBeGreaterThan(0);
    expect(tools.every((t) => ['Read', 'Grep', 'Glob'].includes(t)), `herramientas: ${tools.join(', ')}`).toBe(true);
    // «memory» activa escritura en el agente (documentación de Claude Code): prohibido en agentes de solo lectura.
    expect(fm.memory).toBeUndefined();
    expect(fm.permissionMode).toBeUndefined();
  });

  it.each(['arquitecto-producto', 'contenido-interfaz', 'diseno-visual', 'revision-visual', 'auditoria-ux'])(
    'skill de diseño %s: nombre, descripción, menos de 500 líneas, referencias y scripts citados y existentes',
    (name) => {
      const dir = join(ROOT, '.claude', 'skills', name);
      const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const fm = frontmatter(`.claude/skills/${name}/SKILL.md`);
      expect(fm.name).toBe(name);
      expect(fm.description?.length ?? 0).toBeGreaterThan(120);
      expect(fm.description?.length ?? 0).toBeLessThanOrEqual(1024);
      expect(skill.split(/\r?\n/).length).toBeLessThan(500);
      for (const sub of ['referencia', 'scripts']) {
        let files: string[] = [];
        try {
          files = readdirSync(join(dir, sub));
        } catch {
          continue;
        }
        const cited = [...skill.matchAll(new RegExp(`${sub}/([a-z0-9-]+\\.(?:md|js))`, 'g'))].map((m) => m[1]);
        for (const f of new Set(cited)) expect(files, `${name} cita ${sub}/${f}, que no existe`).toContain(f);
        for (const f of files) expect(cited, `${name}: ${sub}/${f} no se cita desde SKILL.md (no se cargaría nunca)`).toContain(f);
      }
    }
  );

  it('la auditoría corre aislada en el subagente auditor-ux y los agentes precargan las skills de diseño', () => {
    const fm = frontmatter('.claude/skills/auditoria-ux/SKILL.md');
    expect(fm.context).toBe('fork');
    expect(fm.agent).toBe('auditor-ux');
    for (const [file, skills] of [
      ['.claude/agents/auditor-ux.md', ['contenido-interfaz', 'diseno-visual']],
      ['.claude/agents/arquitecto-producto.md', ['arquitecto-producto', 'contenido-interfaz', 'diseno-visual']]
    ] as const) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      const block = text.match(/^skills:\s*\r?\n((?:\s+-\s+[a-z-]+\r?\n)+)/m);
      expect(block, `${file}: «skills» debe ser una lista YAML`).not.toBeNull();
      const listed = [...block![1].matchAll(/-\s+([a-z-]+)/g)].map((m) => m[1]);
      for (const s of skills) expect(listed, `${file} no precarga ${s}`).toContain(s);
    }
  });

  it('la skill cabe en su presupuesto, cita sus referencias y todas existen', () => {
    const dir = join(ROOT, '.claude', 'skills', 'arquitecto-producto');
    const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    expect(skill.split(/\r?\n/).length).toBeLessThan(500);
    expect(frontmatter('.claude/skills/arquitecto-producto/SKILL.md').name).toBe('arquitecto-producto');
    for (const mode of ['auditar', 'planificar', 'diseñar', 'revisar', 'validar']) expect(skill).toContain(`\`${mode}`);
    const cited = [...skill.matchAll(/referencia\/([a-z-]+\.md)/g)].map((m) => m[1]);
    const files = readdirSync(join(dir, 'referencia'));
    for (const f of new Set(cited)) expect(files, `cita referencia/${f}, que no existe`).toContain(f);
    for (const f of files) expect(cited, `referencia/${f} no se cita desde SKILL.md (no se cargaría nunca)`).toContain(f);
    // Piloto PA-PRES-01: la regla ya está escrita (sustituye al marcador «PENDIENTE DE LA REGLA DEL PILOTO»).
    const principios = readFileSync(join(dir, 'referencia', 'principios.md'), 'utf8');
    expect(principios).toContain('Presupuesto de pantalla: «una vista, una pregunta»');
    expect(principios).not.toContain('PENDIENTE DE LA REGLA DEL PILOTO');
    expect(readFileSync(join(ROOT, 'docs', 'ads', 'PATRONES-UI-ADS.md'), 'utf8')).toContain('PA-PRES-01');
  });

  it('la regla por ruta apunta a las pantallas de Ads y no a la lógica de lib/ads', () => {
    const file = join(ROOT, '.claude', 'rules', 'ads-ui.md');
    expect(existsSync(file)).toBe(true);
    const text = readFileSync(file, 'utf8');
    const head = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    const paths = [...head.matchAll(/^\s*-\s*"([^"]+)"/gm)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((p) => p.includes('dashboard/ads/'))).toBe(true);
    expect(paths.some((p) => p.startsWith('lib/'))).toBe(false);
  });
});
