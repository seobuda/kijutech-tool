// Pasa las instrucciones de cada SKILL.md («## Para Brain») a un archivo que el programa puede usar.
//   node scripts/habilidades.js            → lo escribe
//   node scripts/habilidades.js --check    → falla si no está al día
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const RAIZ = path.join(__dirname, '..');
const MODULOS = ['lib/web/habilidades', 'lib/seo/habilidades'];

const skills = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? skills(path.join(dir, d.name)) : d.name === 'SKILL.md' ? [path.join(dir, d.name)] : []));
function leer(archivo) {
  const t = fs.readFileSync(archivo, 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\nname: ([a-z0-9_]+)\ndescription: (.+)\n---\n/.exec(t);
  if (!m) throw new Error(`${archivo}: falta la cabecera con name y description.`);
  if (m[1] !== path.basename(path.dirname(archivo))) throw new Error(`${archivo}: «name» tiene que ser el nombre de su carpeta.`);
  const i = t.indexOf('\n## Para Brain\n');
  return { clave: m[1], descripcion: m[2], texto: i < 0 ? '' : t.slice(i + '\n## Para Brain\n'.length).trim() };
}
let mal = 0;
for (const m of MODULOS) {
  const dir = path.join(RAIZ, m);
  if (!fs.existsSync(dir)) continue;
  const todas = skills(dir).map(leer).sort((a, b) => (a.clave < b.clave ? -1 : 1));
  const rep = todas.find((s, i) => i && s.clave === todas[i - 1].clave);
  if (rep) throw new Error(`${m}: hay dos habilidades «${rep.clave}».`);
  const q = (s) => JSON.stringify(s);
  const filas = todas.map((s) => `  ${s.clave}: {\n    descripcion: ${q(s.descripcion)},\n    huella: '${crypto.createHash('sha256').update(s.texto).digest('hex').slice(0, 12)}',\n    texto: ${q(s.texto)}\n  }`);
  const out = `// Generado por scripts/habilidades.js a partir de cada SKILL.md. No se edita a mano.\nexport const INSTRUCCIONES: Record<string, { descripcion: string; huella: string; texto: string }> = {\n${filas.join(',\n')}\n};\n`;
  const destino = path.join(dir, 'instrucciones.ts');
  const hay = fs.existsSync(destino) ? fs.readFileSync(destino, 'utf8').replace(/\r\n/g, '\n') : '';
  if (hay === out) continue;
  if (process.argv.includes('--check')) {
    console.error(`✗ ${m}/instrucciones.ts no está al día: ejecuta node scripts/habilidades.js`);
    mal++;
  } else {
    fs.writeFileSync(destino, out);
    console.log(`✓ ${m}: ${todas.length} habilidades`);
  }
}
if (mal) process.exit(1);
