# Primeros trabajos del piloto, mirados como Jesús
**Fecha:** 2027-01-01  
**Rama:** feature/marca-i-siguiente  
**Commit:** 41f0e8c850dca1dd8683dcd3644ff5a49d354f6f

## Qué se construyó
Encargo BRAIN-MARCA, base `f10dc066` (en producción desde el 1 ene). Construye Opus 5.6.

- `lib/seo/articulos/rules.ts`: para enlazar con una página afín, la palabra en común tiene que estar en la búsqueda del artículo.
- `app/(dashboard)/dashboard/webs/trabajos/[id]/trabajo.tsx` y `lib/web/runs/ver-rules.ts` (`porMotivo`): las páginas que Brain no pudo cambiar salen agrupadas por motivo desde tres iguales.
- `lib/web/habilidades/tecnico/cadenas/habilidad.ts` y `comun.ts`: el aviso dice qué enlace es el del menú y deja de enseñar un código interno.
- `lib/agentes/integrations.ts`: la búsqueda por cola pide que se resuelvan los enlaces de Google.
- `lib/seo/contenido/briefs.ts` (`retryBrief`): reintentar un guion recupera su hueco en la estrategia, si la apuesta sigue en marcha.
- `lib/seo/estrategia-actions.ts`: al coger trabajo se dice si el piloto ya prepara una tarea.
- Mapa Visual, ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Agrupar solo lo que no pide nada.** Una página que espera una respuesta o que Brain tocó sigue en su tarjeta.
- **`resolve_goto_urls` en la cola.** Según la documentación de DataForSEO, con prioridad alta viene apagado y es gratis. Los dos guiones hechos por cola leyeron cero webs de la competencia. Que esa sea la causa no está comprobado hasta repetirlos.

## Pruebas en real (MuyNoni y DecoranWo, haciendo de Jesús)
- Primer trabajo del piloto en MuyNoni, «Corregir redirecciones»: 15 cambios aprobados y publicados. Leídas las 15 páginas en la web pública: todas enlazan directo.
- En ese trabajo había 57 tarjetas «a mano» con tres motivos: de ahí la agrupación.
- Los guiones «maceteros exterior» y «habitacion infantil», que fallaban siempre, se prepararon.
- Enlaces de dos artículos: salieron páginas útiles y dos que no venían a cuento (alfombras y locales comerciales): de ahí la regla nueva.

## Qué verificar manualmente
- Un trabajo con muchas páginas que Brain no pudo cambiar: una línea por motivo y las páginas plegadas.

## Pendientes detectados
- Con cuatro webs leídas, un guion puede salir con cero subtemas: exige que dos webs coincidan.
- El enlace del menú que da un rodeo lo puede arreglar la habilidad «menú», pero nadie la encarga desde ahí.
- Rehacer los enlaces de los dos artículos, publicarlos en DecoranWo y comprobarlos.
- Revisión: la del registro de Brain, sobre el commit que se publica.
