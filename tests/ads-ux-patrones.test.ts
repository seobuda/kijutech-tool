// Product Architect · fase A (1 dic 2026): lo objetivo de la lista de control de docs/ads/PATRONES-UI-ADS.md, convertido en
// comprobación sobre el código de app/(dashboard)/dashboard/ads, y la definición del arquitecto y del auditor.
//  - Solo tokens de color (AP-11): cero colores fijos, también en hojas de estilo y en la columna global (components/app-shell).
//  - Trinquetes (AP-02, AP-03, AP-08, AP-09): el recuento de hoy no puede subir. Si arreglas casos, baja el número aquí en
//    la misma rama. Si una pantalla nueva necesita uno más, no subas el número: usa la pieza común.
//  - Los dos agentes no pueden escribir (solo Read, Grep, Glob) y la skill cabe en su presupuesto (< 500 líneas).
// Lee el código fuente y afirma. Sin base de datos.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const ADS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads');

function sources(dir = ADS, ext = /\.(tsx|ts)$/): { file: string; src: string }[] {
  const out: { file: string; src: string }[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sources(full, ext));
    else if (ext.test(name)) out.push({ file: relative(ROOT, full).split(sep).join('/'), src: readFileSync(full, 'utf8') });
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
  // Un solo tema para toda la plataforma (regla de Enric, 24 dic 2026): un color fijo no cambia entre claro y oscuro.
  const EXCEPCIONES_COLOR: { file: string; uso: string; motivo: string }[] = [
    { file: 'app/(dashboard)/dashboard/ads/expert-ask.tsx', uso: 'bg-black/40', motivo: 'velo del panel de la IA: oscurece en los dos temas, como el resto de ventanas' },
    { file: 'components/app-shell/app-shell.tsx', uso: 'bg-black/40', motivo: 'velo del menú móvil: oscurece en los dos temas' },
    { file: 'components/app-shell/command-palette.tsx', uso: 'bg-black/30', motivo: 'velo del buscador: oscurece en los dos temas' },
    { file: 'components/app-shell/app-shell.tsx', uso: 'text-white', motivo: 'texto sobre la marca: en oscuro lo cambia la regla .dark .bg-brand.text-white de app/globals.css' },
    { file: 'components/app-shell/nav-list.tsx', uso: 'text-white', motivo: 'contadores del menú sobre marca o rojo: en oscuro los cambia la misma hoja común' },
    { file: 'components/app-shell/app-shell.tsx', uso: 'oklch(0.6_0.2_25)', motivo: 'degradado del logotipo: es la marca, igual en los dos temas' },
    { file: 'components/app-shell/app-shell.tsx', uso: 'ring-black/5', motivo: 'filo del logotipo: decorativo' }
  ];
  const coloresFijos = (src: string): string[] => [
    ...[...src.matchAll(
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|divide|shadow|accent|caret)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?\b(?:\/\d+)?/g
    )].map((m) => m[0]),
    ...[...src.matchAll(/#[0-9a-fA-F]{3,8}\b(?![\w-])|\b(?:rgba?|hsla?|oklch)\([^)]*\)?/g)].map((m) => m[0])
  ];

  it('solo tokens de color: ningún color fijo (hexadecimal, rgb/oklch suelto ni paleta de Tailwind) en las pantallas ni en la columna global (AP-11)', () => {
    const ext = /\.(tsx|ts|css)$/;
    const usos = [...sources(ADS, ext), ...sources(join(ROOT, 'components', 'app-shell'), ext)].flatMap(({ file, src }) => coloresFijos(src).map((uso) => ({ file, uso })));
    const permitido = (u: { file: string; uso: string }) => EXCEPCIONES_COLOR.some((e) => e.file === u.file && e.uso === u.uso);
    expect(usos.filter((u) => !permitido(u)).map((u) => `${u.file}: ${u.uso}`), 'usa los tokens de app/globals.css (bg-card, text-muted-foreground, bg-warning-soft…)').toEqual([]);
    const sobran = EXCEPCIONES_COLOR.filter((e) => !usos.some((u) => u.file === e.file && u.uso === e.uso)).map((e) => `${e.file}: ${e.uso}`);
    expect(sobran, 'excepciones de color que ya no hacen falta: quítalas de la lista').toEqual([]);
  });
  it('la comprobación de color caza de verdad, también en una hoja de estilos', () => {
    expect(coloresFijos('.mode { --background: #111113; color: rgb(1 2 3); }')).toEqual(['#111113', 'rgb(1 2 3)']);
    expect(coloresFijos('className="bg-[#2a1a10] text-white border-zinc-800 bg-card"')).toEqual(['text-white', 'border-zinc-800', '#2a1a10']);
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

  it('explicaciones en «title» sobre elementos HTML se sustituyen por alternativas accesibles (AP-09)', () => {
    const { total, where } = count(/<[a-z][a-z0-9]*\b[^<>]*?\stitle=/g);
    expect(total, `dónde: ${where.join(', ')}`).toBe(0);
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
    expect(readFileSync(join(ROOT, 'lib', 'ads', 'account-header.ts'), 'utf8')).toContain('problemsText(coverage.problems)');
  });
});

// Tanda 2 del recorte de texto (12 dic 2026, docs/diseno/PLAN-RECORTE-ADS-2026-12-12.md): trinquetes de lo que ya se
// recortó. Si arreglas casos, baja el número; si una pantalla nueva necesita uno más, usa la escala o la pieza común.
const HELP_FILES = [
  'page.tsx',
  'hoy-franja.tsx',
  'hoy-views.tsx',
  'task-proposals.tsx',
  'cuentas/[accountId]/resumen-panel.tsx',
  'cuentas/[accountId]/resumen-top.tsx',
  'cuentas/[accountId]/watch-panel.tsx',
  'cuentas/[accountId]/estado-view.tsx',
  'cartera/page.tsx',
  'cartera/cartera-panel.tsx',
  'cartera/cartera-table.tsx',
  'cartera/week-summary.tsx'
];

/** Palabras de dos o más letras; cada `${…}` cuenta como 3 (un dato interpolado suele ser una o dos palabras más). */
function helpWords(t: string): number {
  const vars = (t.match(/\$\{[^}]*\}/g) ?? []).length * 3;
  return vars + (t.replace(/\$\{[^}]*\}/g, ' ').match(/[\p{L}\d]{2,}/gu) ?? []).length;
}

describe('Google Ads · recorte de texto, tanda 2: trinquetes', () => {
  it('letra fuera de escala: como mucho 3 text-[Npx] distintos de 15 px y 5 de 15 px; ninguna mayúscula decorativa', () => {
    const odd = count(/text-\[(?!15px)\d+px\]/g);
    expect(odd.total, odd.where.join(', ')).toBeLessThanOrEqual(3);
    expect(count(/text-\[15px\]/g).total).toBeLessThanOrEqual(5);
    const upper = count(/\buppercase\b/g);
    expect(upper.total, upper.where.join(', ')).toBe(0);
  });
  it('la honestidad va en estados visuales: «eso no es» y «no es «bien»» como mucho una vez cada una', () => {
    const a = count(/eso no es/g);
    const b = count(/no es «(?:todo )?bien»/g);
    expect(a.total, a.where.join(', ')).toBeLessThanOrEqual(1);
    expect(b.total, b.where.join(', ')).toBeLessThanOrEqual(1);
  });
  it('ninguna ayuda «(?)» de Hoy, Resumen y Cartera pasa de 40 palabras (salvo «Ideas rápidas», pendiente de Enric)', () => {
    const long: string[] = [];
    const re = /(?:help|description)=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})|<What>([\s\S]*?)<\/What>/g;
    for (const f of HELP_FILES) {
      const src = readFileSync(join(ADS, f), 'utf8');
      for (const m of src.matchAll(re)) {
        const t = m.slice(1).find((g) => g !== undefined) ?? '';
        if (helpWords(t) > 40) long.push(`${f}: ${t.slice(0, 60)}…`);
      }
    }
    expect(long.length, long.join('\n')).toBeLessThanOrEqual(1);
  });
  it('ningún código de red de Google en crudo en el panel de la cuenta', () => {
    const src = readFileSync(join(ADS, 'cuentas', '[accountId]', 'resumen-panel.tsx'), 'utf8');
    expect(src).not.toMatch(/[>\s]\{u\.network\}|\$\{u\.network\}/);
  });
  it('Cartera: la frescura de los datos a la vista (no dentro del «(?)») y sin pies que lleven a la tabla de debajo', () => {
    const page = readFileSync(join(ADS, 'cartera', 'page.tsx'), 'utf8');
    expect(page).not.toMatch(/description=\{[\s\S]{0,400}freshness\.text/);
    expect(page).toContain('{freshness.text}');
    expect(readFileSync(join(ADS, 'cartera', 'cartera-panel.tsx'), 'utf8')).not.toContain("href: '#cuentas'");
    expect(readFileSync(join(ADS, 'cartera', 'week-summary.tsx'), 'utf8')).not.toContain('cuenta(s)');
  });
  it('«sin comprobar» es un estado gris con icono, no un aviso naranja (PA-06)', () => {
    const card = readFileSync(join(ADS, 'finding-card.tsx'), 'utf8');
    expect(card).not.toMatch(/<Badge tone="warning">sin comprobar/);
    const watch = readFileSync(join(ADS, 'cuentas', '[accountId]', 'watch-panel.tsx'), 'utf8');
    expect(watch).not.toMatch(/sin_comprobar: '(?:text|bg)-warning/);
  });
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
    // El modelo de cada agente lo comprueba tests/protocolo-revision.test.ts contra la tabla de CLAUDE.md.
    ['.claude/agents/arquitecto-producto.md', 'arquitecto-producto'],
    ['.claude/agents/auditor-ux.md', 'auditor-ux']
  ])('%s: solo lee (Read, Grep, Glob) y sin memoria propia', (file, name) => {
    const fm = frontmatter(file);
    expect(fm.name).toBe(name);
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
