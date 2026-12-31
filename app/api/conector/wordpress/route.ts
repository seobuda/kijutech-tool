import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';

// El plugin de WordPress de Brain, para instalarlo y para que se actualice solo. Público a propósito: no lleva ninguna clave.
// Cada web comprueba la firma antes de instalar, así que cambiar este archivo en el servidor no basta para colar otro.
export const dynamic = 'force-dynamic';
const DIR = join(process.cwd(), 'integrations', 'wordpress-connector', 'dist');

export async function GET(req: Request) {
  const version = new URL(req.url).searchParams.has('v');
  try {
    const cuerpo = await readFile(join(DIR, version ? 'version.json' : 'kijutech-connector.zip'));
    return new NextResponse(new Uint8Array(cuerpo), {
      headers: version
        ? { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }
        : { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="kijutech-connector.zip"', 'Cache-Control': 'public, max-age=300' }
    });
  } catch {
    return NextResponse.json({ error: 'El plugin no está disponible ahora.' }, { status: 404 });
  }
}
