// Ejecuta el código de medición en un navegador de mentira y cuenta qué apunta. La prueba le pone delante CODIGO.
const oyentes = { document: {} };
const document = { readyState: 'complete', addEventListener: (n, f) => (oyentes.document[n] ||= []).push(f) };
const window = { dataLayer: undefined };
new Function('window', 'document', CODIGO)(window, document);
let ahora = 1e12;
Date.now = () => (ahora += 5000);
const lanza = (n, e) => (oyentes.document[n] || []).forEach((f) => f(e));
const enlace = (href) => ({ target: { closest: () => ({ getAttribute: () => href }) } });
const forma = (coincide, metodo, clave) => ({ defaultPrevented: false, target: { matches: (s) => coincide.some((c) => s.split(',').includes(c)), getAttribute: () => metodo, querySelector: () => (clave ? {} : null) } });
['tel:+34600111222', 'mailto:ana@example.com', 'https://wa.me/34600111222', 'https://api.whatsapp.com/send?phone=34600111222', 'https://example.com/', '#x', '/wa.me/'].forEach((h) => lanza('click', enlace(h)));
lanza('click', { target: { closest: () => null } });
lanza('submit', forma([], 'post'));              // normal: cuenta
lanza('submit', forma(['.wpcf7-form'], 'post')); // avisa con su propio evento
lanza('wpcf7mailsent', {});                      // cuenta
lanza('submit', forma([], 'get'));
lanza('submit', forma([], 'post', true));
lanza('submit', forma(['.cart'], 'post'));
const l = window.dataLayer;
const limpio = l.every((x) => Object.keys(x).sort().join() === 'event,tipo' && x.event === 'kiju_contacto') && !/600111222|ana@/.test(JSON.stringify(l));
console.log(l.map((x) => x.tipo).join(' ') + ' | ' + (limpio ? 'sin datos' : 'CON DATOS'));
