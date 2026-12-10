import { describe, expect, it } from 'vitest';
import { applyPatch, detectBuilder, extractNodes, parseBlocks, sanitizeHtml, serializeBlockAttributes, textHash, compactSchema } from '@/lib/web/page-schema';

// Datos de ejemplo con la forma real de cada maquetador (Elementor: _elementor_data; Divi 4: shortcodes; Gutenberg y
// Divi 5: bloques). El plugin PHP aplica las mismas reglas.

const ELEMENTOR = JSON.stringify([
  {
    id: 'a1b2c3d',
    elType: 'section',
    settings: { background_color: '#fff' },
    elements: [
      {
        id: 'col1',
        elType: 'column',
        settings: { _column_size: 100 },
        elements: [
          { id: 'h1aaaaa', elType: 'widget', widgetType: 'heading', settings: { title: 'Fisioterapia en Sabadell', header_size: 'h1' }, elements: [] },
          { id: 'tx1bbbb', elType: 'widget', widgetType: 'text-editor', settings: { editor: '<p>Tratamos lesiones <strong>deportivas</strong>.</p>' }, elements: [] },
          { id: 'bt1cccc', elType: 'widget', widgetType: 'button', settings: { text: 'Pide cita', link: { url: 'https://fisio.example.com/cita', is_external: '' } }, elements: [] }
        ]
      }
    ]
  }
]);

const DIVI4 =
  '[et_pb_section fb_built="1"][et_pb_row][et_pb_column type="4_4"]' +
  '[et_pb_text admin_label="Intro"]<p>Bienvenido a la clínica</p>[/et_pb_text]' +
  '[et_pb_button button_text="Reservar" button_url="https://clinica.example.com/reserva" /]' +
  '[et_pb_blurb title="Masajes %22relajantes%22"]<p>Para la espalda</p>[/et_pb_blurb]' +
  '[/et_pb_column][/et_pb_row][/et_pb_section]';

const GUTENBERG = [
  '<!-- wp:heading {"level":2} -->',
  '<h2 class="wp-block-heading">Nuestros servicios</h2>',
  '<!-- /wp:heading -->',
  '',
  '<!-- wp:paragraph -->',
  '<p>Atendemos de <strong>lunes</strong> a viernes. <a href="https://fisio.example.com/horario">Ver horario</a></p>',
  '<!-- /wp:paragraph -->',
  '',
  '<!-- wp:group {"layout":{"type":"constrained"}} -->',
  '<div class="wp-block-group"><!-- wp:paragraph -->',
  '<p>Dentro del grupo</p>',
  '<!-- /wp:paragraph --></div>',
  '<!-- /wp:group -->',
  '',
  '<!-- wp:separator /-->'
].join('\n');

const DIVI5 = [
  '<!-- wp:divi/placeholder -->',
  '<!-- wp:divi/section {"builderVersion":"5.0.0"} -->',
  '<!-- wp:divi/text {"content":{"innerContent":{"desktop":{"value":"\\u003cp\\u003eHola Divi 5\\u003c/p\\u003e"}}},"module":{"decoration":{"spacing":{"desktop":{"value":{"padding":"10px"}}}}}} /-->',
  '<!-- wp:divi/button {"button":{"innerContent":{"desktop":{"value":{"text":"Llámanos","linkUrl":"tel:+34900000000"}}}}} /-->',
  '<!-- /wp:divi/section -->',
  '<!-- /wp:divi/placeholder -->'
].join('\n');

describe('detección del maquetador', () => {
  it('reconoce Elementor, Divi 4, Divi 5, Gutenberg y clásico', () => {
    expect(detectBuilder({ content: '', elementorData: ELEMENTOR, editMode: 'builder' })).toBe('elementor');
    // Sin «builder» no es Elementor aunque quede el meta (página que se dejó de editar con Elementor).
    expect(detectBuilder({ content: GUTENBERG, elementorData: ELEMENTOR, editMode: null })).toBe('gutenberg');
    expect(detectBuilder({ content: DIVI4 })).toBe('divi4');
    expect(detectBuilder({ content: DIVI5 })).toBe('divi5');
    expect(detectBuilder({ content: '<p>Página clásica</p>' })).toBe('clasico');
  });
});

describe('Elementor', () => {
  const page = { content: '', elementorData: ELEMENTOR, editMode: 'builder' };

  it('lista los textos y enlaces de los widgets, no los estilos', () => {
    const nodes = extractNodes(page);
    expect(nodes.map((n) => `${n.id}|${n.campo}`)).toEqual(['el:h1aaaaa|title', 'el:tx1bbbb|editor', 'el:bt1cccc|text', 'el:bt1cccc|link.url']);
    expect(nodes[0]).toMatchObject({ tipo: 'heading', texto: 'Fisioterapia en Sabadell', hash: textHash('Fisioterapia en Sabadell') });
    expect(compactSchema(nodes)).toContain('el:h1aaaaa | title | heading |');
  });

  it('aplica un parche con hash previo y conserva el resto del árbol', () => {
    const nodes = extractNodes(page);
    const r = applyPatch(page, [
      { id: 'el:h1aaaaa', campo: 'title', hash_anterior: nodes[0].hash, valor_nuevo: 'Fisioterapia deportiva en Sabadell' },
      { id: 'el:tx1bbbb', campo: 'editor', hash_anterior: nodes[1].hash, valor_nuevo: '<p>Nuevo <em>texto</em><script>alert(1)</script></p>' }
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const tree = JSON.parse(r.output.elementorData!);
    expect(tree[0].settings.background_color).toBe('#fff');
    expect(tree[0].elements[0].elements[0].settings).toEqual({ title: 'Fisioterapia deportiva en Sabadell', header_size: 'h1' });
    expect(tree[0].elements[0].elements[1].settings.editor).toBe('<p>Nuevo <em>texto</em></p>');
    expect(r.cambios[0]).toEqual({ id: 'el:h1aaaaa', campo: 'title', antes: 'Fisioterapia en Sabadell', despues: 'Fisioterapia deportiva en Sabadell' });
  });

  it('rechaza si el texto cambió entretanto, si el nodo no existe o si la URL no es segura', () => {
    const nodes = extractNodes(page);
    const stale = applyPatch(page, [{ id: 'el:h1aaaaa', campo: 'title', hash_anterior: '0000000000000000', valor_nuevo: 'x' }]);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.errores[0]).toMatch(/hash distinto/);
    const missing = applyPatch(page, [{ id: 'el:zzz', campo: 'title', hash_anterior: nodes[0].hash, valor_nuevo: 'x' }]);
    expect(missing.ok).toBe(false);
    const style = applyPatch(page, [{ id: 'el:h1aaaaa', campo: 'header_size', hash_anterior: textHash('h1'), valor_nuevo: 'h2' }]);
    expect(style.ok).toBe(false);
    const js = applyPatch(page, [{ id: 'el:bt1cccc', campo: 'link.url', hash_anterior: nodes[3].hash, valor_nuevo: 'javascript:alert(1)' }]);
    expect(js.ok).toBe(false);
  });
});

describe('Divi 4 (shortcodes)', () => {
  const page = { content: DIVI4 };

  it('lista atributos de texto y el cuerpo de los módulos hoja', () => {
    const nodes = extractNodes(page);
    expect(nodes.map((n) => `${n.id}|${n.campo}|${n.texto}`)).toEqual([
      'd4:3|contenido|<p>Bienvenido a la clínica</p>',
      'd4:4|attr:button_text|Reservar',
      'd4:4|attr:button_url|https://clinica.example.com/reserva',
      'd4:5|attr:title|Masajes "relajantes"',
      'd4:5|contenido|<p>Para la espalda</p>'
    ]);
  });

  it('parchea por posición sin tocar el resto y sin permitir shortcodes nuevos', () => {
    const nodes = extractNodes(page);
    const r = applyPatch(page, [
      { id: 'd4:3', campo: 'contenido', hash_anterior: nodes[0].hash, valor_nuevo: '<p>Hola [et_pb_code]x[/et_pb_code]</p>' },
      { id: 'd4:5', campo: 'attr:title', hash_anterior: nodes[3].hash, valor_nuevo: 'Masajes "deportivos"' }
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output.content).toContain('[et_pb_text admin_label="Intro"]<p>Hola &#91;et_pb_code&#93;x&#91;/et_pb_code&#93;</p>[/et_pb_text]');
    expect(r.output.content).toContain('[et_pb_blurb title="Masajes %22deportivos%22"]');
    expect(r.output.content).toContain('[et_pb_button button_text="Reservar"');
    // Tras el parche el esquema se vuelve a leer igual de bien (la página no se rompe).
    expect(extractNodes({ content: r.output.content! })).toHaveLength(5);
  });
});

describe('Gutenberg', () => {
  const page = { content: GUTENBERG };

  it('analiza los bloques como parse_blocks y lista textos y enlaces de los bloques hoja', () => {
    expect(parseBlocks(GUTENBERG).map((b) => b.name)).toEqual(['core/heading', 'core/paragraph', 'core/group', 'core/separator']);
    const nodes = extractNodes(page);
    expect(nodes.map((n) => `${n.id}|${n.campo}|${n.texto}`)).toEqual([
      'gb:0|texto:0|Nuestros servicios',
      'gb:1|texto:0|Atendemos de',
      'gb:1|texto:1|lunes',
      'gb:1|texto:2|a viernes.',
      'gb:1|texto:3|Ver horario',
      'gb:1|href:0|https://fisio.example.com/horario',
      'gb:2.0|texto:0|Dentro del grupo'
    ]);
  });

  it('cambia solo el texto (el bloque sigue siendo válido) y escapa el HTML', () => {
    const nodes = extractNodes(page);
    const r = applyPatch(page, [
      { id: 'gb:0', campo: 'texto:0', hash_anterior: nodes[0].hash, valor_nuevo: 'Servicios & tarifas <b>2027</b>' },
      { id: 'gb:1', campo: 'href:0', hash_anterior: nodes[5].hash, valor_nuevo: '/horario' },
      { id: 'gb:2.0', campo: 'texto:0', hash_anterior: nodes[6].hash, valor_nuevo: 'Texto del grupo' }
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output.content).toContain('<h2 class="wp-block-heading">Servicios &amp; tarifas &lt;b&gt;2027&lt;/b&gt;</h2>');
    expect(r.output.content).toContain('<a href="/horario">Ver horario</a>');
    expect(r.output.content).toContain('<p>Texto del grupo</p>');
    expect(r.output.content).toContain('<!-- wp:heading {"level":2} -->');
    expect(parseBlocks(r.output.content!).map((b) => b.name)).toEqual(['core/heading', 'core/paragraph', 'core/group', 'core/separator']);
  });
});

describe('Divi 5 (bloques divi/*)', () => {
  const page = { content: DIVI5 };

  it('lista los textos de innerContent del JSON y no los estilos', () => {
    const nodes = extractNodes(page);
    expect(nodes.map((n) => `${n.id}|${n.campo}|${n.texto}`)).toEqual([
      'gb:0.0.0|attr:content.innerContent.desktop.value|<p>Hola Divi 5</p>',
      'gb:0.0.1|attr:button.innerContent.desktop.value.text|Llámanos',
      'gb:0.0.1|attr:button.innerContent.desktop.value.linkUrl|tel:+34900000000'
    ]);
  });

  it('reescribe el JSON como serialize_block_attributes y conserva el resto de atributos', () => {
    const nodes = extractNodes(page);
    const r = applyPatch(page, [{ id: 'gb:0.0.0', campo: nodes[0].campo, hash_anterior: nodes[0].hash, valor_nuevo: '<p>Hola <strong>de nuevo</strong></p>' }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output.content).toContain('\\u003cp\\u003eHola \\u003cstrong\\u003ede nuevo\\u003c/strong\\u003e');
    expect(r.output.content).toContain('"padding":"10px"');
    const again = extractNodes({ content: r.output.content! });
    expect(again[0].texto).toBe('<p>Hola <strong>de nuevo</strong></p>');
    expect(serializeBlockAttributes({ a: '--><' })).toBe('{"a":"\\u002d\\u002d\\u003e\\u003c"}');
    const bad = applyPatch(page, [{ id: 'gb:0.0.1', campo: nodes[2].campo, hash_anterior: nodes[2].hash, valor_nuevo: 'javascript:alert(1)' }]);
    expect(bad.ok).toBe(false);
  });
});

describe('saneado y límites', () => {
  it('quita scripts, estilos, atributos y enlaces peligrosos', () => {
    expect(sanitizeHtml('<p onclick="x()">Hola<script>alert(1)</script><a href="javascript:x">y</a><a href="https://ok.es">z</a></p>')).toBe('<p>Hola<a>y</a><a href="https://ok.es">z</a></p>');
  });

  it('un parche vacío, repetido o demasiado grande no se aplica', () => {
    const page = { content: GUTENBERG };
    expect(applyPatch(page, []).ok).toBe(false);
    const n = extractNodes(page)[0];
    const op = { id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: 'x' };
    expect(applyPatch(page, [op, op]).ok).toBe(false);
    expect(applyPatch(page, Array.from({ length: 51 }, () => op)).ok).toBe(false);
    expect(applyPatch({ content: '<p>clásica</p>' }, [op]).ok).toBe(false);
  });
});
