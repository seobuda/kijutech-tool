import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PrivateBriefConfig } from '@/lib/operaciones/private-brief';
import { savePrivateBriefAction } from './private-brief-actions';

export function PrivateBriefSettings({ config, result }: { config: PrivateBriefConfig; result?: string }) {
  return (
    <details className="space-y-3 rounded-lg border p-4" open={result === 'error' || undefined}>
      <summary className="cursor-pointer text-sm font-medium">
        Configurar cierres del equipo
        {/* Estado según la configuración guardada, visible con el resumen cerrado. */}
        <span className="ml-2 rounded-full border px-2 py-0.5 text-xs font-normal text-muted-foreground">
          {config.enabled ? 'Activo' : 'Desactivado'}
        </span>
      </summary>
      <form className="space-y-3" action={savePrivateBriefAction}>
        <p className="text-sm text-muted-foreground">
          Vincula hasta tres personas con sus tareas privadas de ClickUp. Cada comentario de entrega empieza por «Cierre:».
          Para una entrega posterior al día local, indica «Cierre AAAA-MM-DD:». Añade «Decisión:» o «Bloqueo:» en otra línea cuando requiera atención.
        </p>
        {Array.from({ length: 3 }, (_, index) => (
          <fieldset key={index} className="grid gap-2 sm:grid-cols-2" aria-label={'Vínculo ' + (index + 1)}>
            <label className="space-y-1 text-xs">
              <span>ID de la persona en ClickUp</span>
              <Input name={'person-' + index} inputMode="numeric" pattern="[0-9]{1,20}" maxLength={20} defaultValue={config.sources[index]?.personId} />
            </label>
            <label className="space-y-1 text-xs">
              <span>ID de la tarea privada</span>
              <Input name={'thread-' + index} pattern="[a-zA-Z0-9_\-]{1,40}" maxLength={40} defaultValue={config.sources[index]?.threadId} />
            </label>
          </fieldset>
        ))}
        <label className="flex items-center gap-2 text-sm">
          <input name="enabled" type="checkbox" defaultChecked={config.enabled} />
          Generar el parte los días laborables a las 07:00 (Madrid)
        </label>
        {result === 'error' && <p role="alert" className="text-sm text-destructive">No se pudo guardar. Comprueba los dos ID de cada vínculo y que cada persona aparezca una sola vez.</p>}
        <Button type="submit" size="sm">Guardar</Button>
      </form>
    </details>
  );
}
