// Código QR del enlace para reseñar, como SVG (26 dic 2026). PURO y sin dependencias. Solo lo que hace falta aquí: modo byte,
// corrección M y versiones 1 a 6 (hasta 106 letras). Si no cabe, devuelve nulo y se usa el enlace.
/** Por versión: bloques, datos por bloque y corrección por bloque (nivel M, ISO/IEC 18004). */
const V = [[1, 16, 10], [1, 28, 16], [1, 44, 26], [2, 32, 18], [2, 43, 24], [4, 27, 16]] as const;

function mul(a: number, b: number): number {
  let r = 0;
  for (let i = 7; i >= 0; i--) r = ((r << 1) ^ ((r >>> 7) * 0x11d)) ^ (((b >>> i) & 1) * a);
  return r;
}
/** Corrección Reed-Solomon de un bloque. */
export function correction(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) gen = [...gen, 0].map((c, j) => c ^ (j ? mul(gen[j - 1], root) : 0));
  const rem = new Array<number>(n).fill(0);
  for (const d of data) {
    const f = d ^ rem.shift()!;
    rem.push(0);
    for (let i = 0; i < n; i++) rem[i] ^= mul(gen[i + 1], f);
  }
  return rem;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];
/** Los 15 bits de formato: nivel M y máscara. */
export function formatBits(mask: number): number {
  let rem = mask;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((mask << 10) | rem) ^ 0x5412;
}

/** Cuánto le cuesta leerlo a una cámara: rachas, bloques de 2×2, falsos localizadores y reparto de negro. */
function penalty(m: boolean[][]): number {
  const size = m.length;
  let p = 0;
  let dark = 0;
  for (const g of [m, m.map((_, i) => m.map((r) => r[i]))])
    for (const row of g) {
      const s = row.map((c) => (c ? '1' : '0')).join('');
      for (const run of s.match(/0{5,}|1{5,}/g) ?? []) p += run.length - 2;
      p += 40 * ((s.match(/(?=00001011101)/g)?.length ?? 0) + (s.match(/(?=10111010000)/g)?.length ?? 0));
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  return p + 10 * Math.floor(Math.abs((dark * 100) / size ** 2 - 50) / 5);
}

/** La cuadrícula del QR (verdadero = negro). Nulo si el texto no cabe. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  const v = V.findIndex(([b, d]) => bytes.length + 2 <= b * d);
  if (!bytes.length || v < 0) return null;
  const [blocks, perBlock, ec] = V[v];
  // Modo (4 bits), longitud (8), datos y relleno.
  const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0];
  const data = Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[i * 2] << 4) | nibbles[i * 2 + 1]);
  for (let pad = 0xec; data.length < blocks * perBlock; pad ^= 0xec ^ 0x11) data.push(pad);
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * perBlock, (i + 1) * perBlock));
  const checks = parts.map((d) => correction(d, ec));
  const words: number[] = [];
  for (let i = 0; i < perBlock; i++) for (const d of parts) words.push(d[i]);
  for (let i = 0; i < ec; i++) for (const c of checks) words.push(c[i]);

  const size = 21 + v * 4;
  const m = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    m[y][x] = on;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const square = (cx: number, cy: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, r === 4 ? d !== 2 && d !== 4 : d !== 1);
      }
  };
  square(3, 3, 4);
  square(size - 4, 3, 4);
  square(3, size - 4, 4);
  if (v) square(size - 7, size - 7, 2);
  const format = (mask: number) => {
    const bits = formatBits(mask);
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  // Datos en zigzag, de abajo a la derecha hacia arriba, de dos en dos columnas y saltando la de sincronía.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++)
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (fixed[y][x] || i >= words.length * 8) continue;
        m[y][x] = ((words[i >> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
  }
  const flip = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x];
  };
  let best = { mask: 0, score: Infinity };
  for (let mask = 0; mask < 8; mask++) {
    flip(mask);
    format(mask);
    const score = penalty(m);
    if (score < best.score) best = { mask, score };
    flip(mask);
  }
  flip(best.mask);
  format(best.mask);
  return m;
}

/** SVG en blanco y negro con su margen: se lee igual en claro, en oscuro y en papel. */
export function qrSvg(text: string): string | null {
  const m = qrMatrix(text);
  if (!m) return null;
  const side = m.length + 8;
  const path = m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path fill="#000" d="${path}"/></svg>`;
}
