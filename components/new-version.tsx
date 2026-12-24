'use client';

// Versión nueva de la herramienta (2 dic 2026). Tras un despliegue, una pestaña abierta con la versión anterior llama a
// Server Actions que ya no existen (Next lanza UnrecognizedActionError). Antes eso llenaba el registro de errores (75
// veces en 12 minutos desde Correos, que consulta cada 10 s) y la pantalla fallaba sin decir por qué. Ahora se reconoce,
// no se informa como error y se muestra una barra para recargar. No se recarga sola: podría haber algo sin guardar.
import { useEffect, useState } from 'react';
import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

const EVENT = 'kiju:nueva-version';

/** ¿Es el fallo de una pestaña con la versión anterior? (el tipo de Next y, de respaldo, su texto) */
export function isStaleDeploymentError(e: unknown): boolean {
  try {
    if (unstable_isUnrecognizedActionError(e)) return true;
  } catch {
    /* si Next cambia la función, queda el respaldo por texto */
  }
  if (!(e instanceof Error)) return false;
  return e.name === 'UnrecognizedActionError' || /Server Action "?[0-9a-f]{40,64}"? was not found on the server/i.test(e.message);
}

/** Pide que se muestre la barra «Hay una versión nueva». */
export function announceNewVersion(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(EVENT));
}

/** Textos comunes de las páginas de error cuando la causa es esta (app/error.tsx, Ads y proyectos). */
export const NEW_VERSION_TITLE = 'Hay una versión nueva';
export const NEW_VERSION_TEXT = 'La herramienta se ha actualizado y la última acción no se ha completado. Recarga la página y repítela.';

/** Cabecera con la que Next contesta a una acción que ya no existe en esta versión (app-router-headers.js, 16.4.5). */
const ACTION_NOT_FOUND = 'x-nextjs-action-not-found';

/**
 * Mira las respuestas de `fetch` y avisa si Next dice que la acción ya no existe (24 dic 2026). Muchas pantallas capturan
 * el fallo de su acción y solo dicen «No se pudo guardar»: el error no llegaba al informador y la barra no salía. Solo
 * observa: devuelve la misma respuesta y deja pasar los mismos errores. Devuelve cómo quitarlo.
 */
export function watchStaleActions(target: { fetch: typeof fetch }, onStale: () => void): () => void {
  const original = target.fetch;
  const watched: typeof fetch = async (...args) => {
    const res = await original.apply(target, args);
    if (res.headers?.get(ACTION_NOT_FOUND) === '1') onStale();
    return res;
  };
  target.fetch = watched;
  return () => {
    if (target.fetch === watched) target.fetch = original;
  };
}

/** Barra fija con el botón de recargar; se pinta una vez en el layout del panel. */
export function NewVersionBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(true);
    window.addEventListener(EVENT, on);
    const unwatch = watchStaleActions(window, on);
    return () => {
      window.removeEventListener(EVENT, on);
      unwatch();
    };
  }, []);
  if (!show) return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-0 z-50 border-t bg-primary text-primary-foreground shadow-lg">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3 text-sm">
        <p className="min-w-0 flex-1">
          <strong>Hay una versión nueva de la herramienta.</strong> Recarga la página para seguir trabajando. Si estabas escribiendo
          algo que no se ha guardado, cópialo antes.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary-foreground px-3 py-1.5 font-medium text-primary hover:opacity-90"
        >
          <RefreshCw className="size-4" aria-hidden />
          Recargar
        </button>
      </div>
    </div>
  );
}
