'use client';

// Conectar una web: descargar el plugin, pegar un código y comprobar. Ya conectada, qué puede hacer Brain en ella.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { AvisoAccion, useAccionTarea } from '@/components/tareas/accion';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { boton, Caja, Chip } from '@/components/ui/piezas';
import { ajustarWebAction, comprobarConexionAction, noEsWordPressAction, prepararConexionAction, webDePruebasAction } from '@/lib/web/runs-actions';

type Web = { id: string; preparada: boolean; conectada: boolean; activa: boolean; apagadas: string[]; version: string; editores: string; soloLectura: boolean; /** Aquí Brain prueba lo que aún no hace en las webs de clientes. */ pruebas: boolean };
type RecetaFila = { key: string; area: string; accion: string; /** Aún sin su prueba real. */ prueba: boolean; /** El plugin de esa web lo permite. */ sabe: boolean };

function Pasos({ projectId, admin, siteId, preparada, volver }: { projectId: string; admin: string; siteId: string | null; preparada: boolean; /** Solo si ya estaba conectada: vuelve sin tocar nada. */ volver?: () => void }) {
  const a = useAccionTarea();
  const router = useRouter();
  const [codigo, setCodigo] = useState<string | null>(null);
  const [web, setWeb] = useState(siteId);
  const [avisa, setAvisa] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [pide, empezar] = useTransition();
  const generar = () => empezar(async () => {
    const r = await prepararConexionAction(projectId).catch(() => null);
    if (r?.ok) { setCodigo(r.codigo); setWeb(r.siteId); setCopiado(false); a.setAviso(null); } else a.setAviso({ ok: false, texto: r?.error ?? 'No se pudo generar el código.' });
  });
  const paso = 'flex flex-col gap-3 border-t pt-4 first:border-0 first:pt-0';
  return (
    <Caja className="space-y-4">
      <ol className="space-y-4">
        <li className={paso}>
          <h2 className="text-lg font-semibold">1. Instala el plugin</h2>
          <p className="max-w-prose text-sm">En WordPress: Plugins → Añadir → Subir plugin. Actívalo.</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/conector/wordpress" download className={boton('secundario')}>Descargar el plugin</a>
            <a href={`${admin}plugin-install.php?tab=upload`} target="_blank" rel="noreferrer" className={`${boton()} gap-1.5`}>Abrir WordPress<ExternalLink className="size-4" aria-hidden /><span className="sr-only">(pestaña nueva)</span></a>
          </div>
        </li>
        <li className={paso}>
          <h2 className="text-lg font-semibold">2. Pega el código</h2>
          <p className="max-w-prose text-sm">En WordPress: Ajustes → Kijutech.</p>
          {codigo ? (
            <div className="space-y-2">
              <input readOnly aria-label="Código de conexión" value={codigo} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border bg-background px-3 py-2 font-mono text-sm" />
              <button type="button" onClick={() => void navigator.clipboard.writeText(codigo).then(() => setCopiado(true)).catch(() => undefined)} className={boton('secundario')}>{copiado ? 'Copiado' : 'Copiar el código'}</button>
              <p className="text-sm text-muted-foreground">Solo se enseña ahora. No lo mandes por chat ni correo.</p>
            </div>
          ) : avisa ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="basis-full text-sm font-medium">El código actual deja de valer: Brain no podrá trabajar hasta pegar el nuevo.</p>
              <button type="button" disabled={pide} onClick={generar} className={boton('principal')}>{pide ? 'Un momento…' : 'Sí, generar otro'}</button>
              <button type="button" autoFocus disabled={pide} onClick={() => setAvisa(false)} className={boton('borde')}>Volver</button>
            </div>
          ) : <button type="button" disabled={pide} onClick={() => (volver ? setAvisa(true) : generar())} className={`${boton('secundario')} self-start`}>{pide ? 'Un momento…' : preparada ? 'Generar otro código' : 'Generar el código'}</button>}
        </li>
        <li className={paso}>
          <h2 className="text-lg font-semibold">3. Comprueba</h2>
          <button type="button" disabled={a.pendiente || !web} onClick={() => a.enviar(() => comprobarConexionAction(web!), volver)} className={`${boton('principal')} self-start`}>{a.pendiente ? 'Comprobando…' : 'Comprobar la conexión'}</button>
        </li>
      </ol>
      {!volver && !codigo && <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => noEsWordPressAction(projectId), () => router.refresh())} className={boton('borde')}>La web no es WordPress</button>}
      {volver && !codigo && <button type="button" onClick={volver} className={boton('borde')}>Dejarla como está</button>}
      <AvisoAccion aviso={a.aviso} lento={a.lento} />
    </Caja>
  );
}

/** Alguien dijo que la web no es WordPress: se ve, y se puede corregir. */
function SinWordPress({ projectId }: { projectId: string }) {
  const a = useAccionTarea();
  const router = useRouter();
  return (
    <Caja className="space-y-4">
      <h2 className="text-lg font-semibold">Marcada como web que no es WordPress</h2>
      <p className="max-w-prose text-sm">Brain no trabaja en ella: sus tareas se hacen a mano.</p>
      <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => noEsWordPressAction(projectId, false), () => router.refresh())} className={boton('secundario')}>{a.pendiente ? 'Un momento…' : 'Sí es WordPress'}</button>
      <AvisoAccion aviso={a.aviso} lento={a.lento} />
    </Caja>
  );
}

function Conectada({ projectId, site, recetas, administra, cambiar }: { projectId: string; site: Web; recetas: RecetaFila[]; administra: boolean; cambiar: () => void }) {
  const a = useAccionTarea();
  const router = useRouter();
  const [activa, setActiva] = useState(site.activa);
  const [apagadas, setApagadas] = useState(site.apagadas);
  // Se decide al entrar: si dependiera de las casillas, el área se cerraría al marcar la última.
  const [abiertas] = useState(() => [...new Set(recetas.filter((r) => !r.sabe || site.apagadas.includes(r.key)).map((r) => r.area))]);
  const guardar = (v: boolean, off: string[]) => {
    const [antes, antesOff] = [activa, apagadas];
    setActiva(v);
    setApagadas(off);
    a.enviar(() => ajustarWebAction(site.id, v, off), () => router.refresh(), () => { setActiva(antes); setApagadas(antesOff); });
  };
  const fila = 'flex min-h-11 items-center gap-3 text-sm';
  return (
    <Caja className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Conectada</h2>
        <Chip tono={site.soloLectura ? 'aviso' : 'bien'}>{site.soloLectura ? 'Solo lectura' : 'Lista'}</Chip>
        {site.pruebas && <Chip>Web de pruebas</Chip>}
        <span className="text-sm text-muted-foreground">Plugin {site.version}{site.editores && ` · ${site.editores}`}</span>
      </div>
      <label className={`${fila} font-semibold`}><input type="checkbox" checked={activa} disabled={a.pendiente} onChange={() => guardar(!activa, apagadas)} className="size-5 accent-brand" />Brain puede trabajar en esta web</label>
      <fieldset disabled={!activa || a.pendiente} className="space-y-1 border-t pt-3 disabled:opacity-60">
        <legend className="sr-only">Qué puede hacer</legend>
        {[...new Set(recetas.map((r) => r.area))].map((area) => {
          const suyas = recetas.filter((r) => r.area === area);
          const van = suyas.filter((r) => r.sabe && !apagadas.includes(r.key)).length;
          return (
            <details key={area} className="group/d" open={abiertas.includes(area)}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden"><ChevronRight className="size-4 transition-transform group-open/d:rotate-90" aria-hidden />{area}{' '}<span className="tabular-nums text-muted-foreground">{van} de {suyas.length}<span className="sr-only"> encendidos</span></span></summary>
              {suyas.map((r) => (
                <label key={r.key} className={`${fila} pl-6`}>
                  <input type="checkbox" checked={r.sabe && !apagadas.includes(r.key)} disabled={!r.sabe} onChange={() => guardar(activa, apagadas.includes(r.key) ? apagadas.filter((x) => x !== r.key) : [...apagadas, r.key])} className="size-5 accent-brand" />
                  {r.accion}{' '}{r.prueba && <Chip>En prueba</Chip>}{' '}{!r.sabe && <span className="text-muted-foreground">El plugin no lo permite aquí</span>}
                </label>
              ))}
            </details>
          );
        })}
      </fieldset>
      {administra && <label className={`${fila} border-t pt-3`}><input type="checkbox" checked={site.pruebas} disabled={a.pendiente} onChange={() => a.enviar(() => webDePruebasAction(site.id, !site.pruebas), () => router.refresh())} className="size-5 accent-brand" /><span>Es una web de pruebas{' '}<span className="block text-muted-foreground">Aquí Brain hace también trabajos sin probar. No la marques en la web de un cliente.</span></span></label>}
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Link href={`/dashboard/projects/${projectId}/tareas`} className={boton('principal')}>Ver sus tareas</Link>
        <button type="button" disabled={a.pendiente} onClick={() => a.enviar(() => comprobarConexionAction(site.id))} className={boton()}>Comprobar otra vez</button>
        <button type="button" onClick={cambiar} className={boton('borde')}>Volver a conectar</button>
      </div>
      <AvisoAccion aviso={a.aviso} lento={a.lento} />
    </Caja>
  );
}

export function Conectar({ projectId, admin, site, recetas, administra, sinWordPress }: { projectId: string; admin: string; site: Web | null; recetas: RecetaFila[]; administra: boolean; /** Una persona dijo que no es WordPress. */ sinWordPress: boolean }) {
  const [otra, setOtra] = useState(false);
  if (site?.conectada && !otra) return <Conectada projectId={projectId} site={site} recetas={recetas} administra={administra} cambiar={() => setOtra(true)} />;
  if (sinWordPress) return <SinWordPress projectId={projectId} />;
  return <Pasos projectId={projectId} admin={admin} siteId={site?.id ?? null} preparada={Boolean(site?.preparada)} volver={otra ? () => setOtra(false) : undefined} />;
}
