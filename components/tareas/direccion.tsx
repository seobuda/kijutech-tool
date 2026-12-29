import { ExternalLink } from 'lucide-react';
import { Copiar } from './copiar';
import { enlace, sinProtocolo } from './formato';

/** Una dirección que se abre en otra pestaña y se copia entera. */
export function Direccion({ url }: { url: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <a href={enlace(url)} target="_blank" rel="noopener noreferrer" className="relative inline-flex min-h-11 min-w-0 items-center gap-1.5 underline underline-offset-4 hover:text-brand focus-visible:outline-2 focus-visible:outline-ring">
        <span className="min-w-0 [overflow-wrap:anywhere]">{sinProtocolo(url)}</span>
        <ExternalLink className="size-4 shrink-0" aria-hidden />
        <span className="sr-only">(se abre en otra pestaña)</span>
      </a>
      <Copiar texto={enlace(url)} />
    </div>
  );
}
