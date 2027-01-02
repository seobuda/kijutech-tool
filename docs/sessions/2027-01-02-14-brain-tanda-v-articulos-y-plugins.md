# Artículos sin paradas y plugins con su motivo
**Fecha:** 2027-01-02  
**Rama:** feature/marca-v-contacto-articulos  
**Commit:** defc639f

Encargo BRAIN-MARCA. Sale de hacer de Jesús en decoranwo.com y muynoni.com: un artículo de principio a fin y una ronda de mantenimiento. Base de la publicación: `6142fe75`, junto con R, S, T y U.

## Qué se construyó
- `lib/seo/contenido/article-rules.ts` y `briefs.ts`: quien redacta sabe si la web tiene página de contacto. Ya no deja «[verificar: vía de contacto…]», que paraba el borrador.
- `lib/seo/articulos/rules.ts` y `articulos.ts`: la página de contacto se enlaza donde el texto la nombra, nunca en «Te puede interesar».
- `lib/web/entradas.ts`: si varias fotos empatan, antes la de la palabra que más repite el artículo.
- «Poner portada» en un artículo ya publicado, sin retirarlo (`lib/core/entradas.ts`, `lib/web/entradas.ts`, `articulos-actions.ts`, `piezas-articulo.tsx`). Permiso `seo`, como publicar.
- `lib/seo/inventario-actions.ts`: al aprobar una propuesta, el artículo entra en la cola en ese momento.
- `lib/web/habilidades/mantenimiento/actualizar/habilidad.ts`: si la versión nueva pide otro PHP o WordPress, lo dice.
- `lib/seo/cartera/rules.ts`: «Empieza el 4 de enero» en vez de «Aún no ha empezado».
- `brain.tsx` y `trabajo.tsx`: no llaman páginas a los plugins.
- `docs/web/habilidades/PLAN-SEGURIDAD-PLUGINS.md`: plan con medidas, sin construir.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **La página de contacto se busca entre las que Brain puede enlazar.** Si no está ahí, el texto no nombra ninguna vía: mejor sin llamada que con una inventada.
- **Portada en lo publicado:** solo si no tiene. Cambiar una que ya está sigue siendo de WordPress.

## Qué verificar manualmente
- En MuyNoni, «Poner portada» en el artículo de body pump y mirar la portada de la web.
- Un artículo nuevo de DecoranWo: que enlace con `/contacto/` y que la primera foto sea de una cocina.

## Pendientes detectados
- Revisión de código y de diseño del rango completo.
- decoranwo.com: licencia de Gravity Forms caducada, PublishPress pide otro PHP y Elementor se actualiza a mano.
- muynoni.com usa PHP 8.0, sin arreglos de seguridad desde noviembre de 2023.
