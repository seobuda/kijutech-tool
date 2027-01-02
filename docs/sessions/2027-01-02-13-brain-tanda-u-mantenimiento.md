# Mantenimiento: limpiar el mapa del sitio y enlaces de cabecera y pie
**Fecha:** 2027-01-02  
**Rama:** feature/marca-u-mantenimiento  
**Commit:** e6db32d6

Encargo BRAIN-MARCA. Base de la publicación: `6142fe75`. Se publica junto con las tandas R, S y T.

## Qué se construyó
- `lib/web/habilidades/tecnico/mapa_sitio/`: habilidad nueva, en prueba. Lee el mapa del sitio desde fuera. Si lista páginas de carrito, pago, cuenta o gracias que ya están ocultas a Google, las marca en el plugin de SEO y comprueba que salen del mapa. Las demás (por ejemplo, la tienda) las decide una persona.
- `lib/seo/tareas/ejecutor.ts` y `ejecucion.ts`: «Limpiar el sitemap» la hace Brain. Si el mapa falta o no se abre, sigue a mano.
- `lib/web/habilidades/tecnico/cadenas/habilidad.ts` (versión 2): cambia también los enlaces con rodeo de la cabecera y el pie, una vez para toda la web.
- `lib/web/habilidades/comun/plantillas.ts`: `enlacesFijos`, compartido por `cadenas` y `rotas`.
- `lib/seo/tareas/origenes.ts`: de un enlace que sale en toda la web se pasa una página de ejemplo.
- `lib/web/habilidades/comun.ts`: `ocultaEnGoogle`, que lee las directivas de una en una.
- `docs/web/habilidades/PLAN-RENDIMIENTO.md`: plan con medidas, sin construir.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Mapa del sitio sin tocar el plugin.** Alternativas: filtrar el mapa desde el conector (una pieza distinta por plugin de SEO) o dejarlo a mano. Marcar la página en el plugin de SEO usa una operación que ya existe y se deshace igual. Solo se aplica a páginas ya ocultas, así que nada visible desaparece de Google.
- **Hueco en la tanda T.** Un enlace roto que está en casi todas las páginas no le llegaba a Brain con ningún ejemplo y no se miraba el pie. Era justo el caso de decoranwo.com. Corregido antes de publicar.
- **Revisión de código** (Sonnet 5.6, ad03a091): aprobar, con dos avisos medios y tres bajos, todos corregidos. La habilidad del mapa podía ocultar `/formas-de-pago/` o `/pruebas-de-alergia/` si llevaban a otra página. Ahora solo toca carrito, pago, cuenta, acceso y gracias, y nada si la web entera está oculta.
- **Copia previa** también cuando un trabajo cambia la cabecera o el pie, si la web puede hacerla. Era un aviso abierto de la tanda T.

## Qué verificar manualmente
- En decoranwo.com, las páginas `/cart/`, `/my-account/` y `/checkout/` salen del mapa; `/shop/` queda a mano.
- Repetir el enlace `/servicios/` del pie eligiendo página.

## Pendientes detectados
- Revisión de código y de diseño del rango completo, y prueba real de `mapa_sitio` y de `cadenas` en el pie.
- Comprobado en el WordPress de pruebas (`prueba.py mapa`, 16 bien): con Yoast, SEOPress y All in One SEO la página sale del mapa y vuelve al deshacer. Rank Math guarda el mapa hecho y no se entera: hasta que el plugin 2.7.0 lo vacíe, Brain avisa de que sigue ahí. Falta verlo en una web real.
- Los enlaces con rodeo del menú clásico de WordPress siguen a mano.
- `tests/web-runs.test.ts`, «lo aprobado no espera…», falló una vez (2 trabajos en cola en vez de 1) y pasó en las dos repeticiones. Causa sin demostrar.
