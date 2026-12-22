import 'server-only'
// Rutas antiguas de Google Ads: llevan a su pantalla nueva sin perder el periodo, el mes ni «Solo lo mío». Los enlaces de avisos,
// correos y marcadores ya repartidos siguen valiendo. Solo redirige lo que tiene un destino único; lo demás se queda donde está.
import { redirect } from 'next/navigation'
import { destinationHref, resolveLegacy } from './destinations'

export function redirectLegacy(pathname: string, params: Record<string, string | undefined> | undefined): void {
  const search = new URLSearchParams(Object.entries(params ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')).toString()
  const legacy = resolveLegacy({ pathname, search: search ? `?${search}` : '' })
  if (legacy.status === 'mapped') redirect(destinationHref(legacy.target, legacy.context))
}
