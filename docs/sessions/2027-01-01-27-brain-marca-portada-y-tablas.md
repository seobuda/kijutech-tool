# Portada y tablas: plugin 2.2
**Fecha:** 2027-01-01  
**Rama:** feature/marca-l-portada  
**Commit:** a645df3d39228f0905cf3a07c906a57bf7eb876d

## Qué se construyó
Encargo BRAIN-MARCA, base `879a1a84` (en producción). Construye Opus 5.6.

- `class-v21-portada.php` (plugin): `portada.poner` pone, quita y deshace la imagen destacada de entradas y páginas.
- `class-v21-medios.php`: la biblioteca se busca por palabras, con título y miniatura.
- `class-v2-textos.php`: bloque `tabla`.
- `lib/core/entradas.ts` y `lib/web/entradas.ts`: `portadas()` propone hasta seis fotos; `publicar()` pone la elegida y publica en una sola petición.
- `lib/web/articulo-bloques.ts`: la tabla va entera si el plugin de esa web sabe de tablas.
- `piezas-articulo.tsx`: la portada se elige al confirmar «Publicar en la web».
- Protocolo del conector, Mapa Visual y ESTADO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna.

## Trabajo hecho como Jesús en muynoni.com
| Trabajo | Resultado, mirado en la web |
|---|---|
| Datos del negocio | Publicados con nombre y redes. Antes hubo que completar la ficha (15 % a 62 %) y quitarle «(prueba)» al nombre |
| 35 descripciones para Google | Publicadas. Cinco miradas: una sola por página y con el texto aprobado |
| Enlaces rotos hacia otras webs, 17 páginas | Publicado. Los 22 destinos se abrieron antes desde fuera: todos rotos. Cinco páginas miradas: sin el enlace y con su texto |

## Decisiones técnicas tomadas en auto mode
- Protocolo de decisión y auditoría de Fable en [PLAN-PLUGIN-2-2](../web/habilidades/PLAN-PLUGIN-2-2.md).
- **Ninguna foto viene elegida.** Una que no tiene que ver es peor que ninguna: la elige quien publica.
- **El permiso va en «Imágenes».** Una web que no lo tenga encendido sigue como hasta ahora.
- **La portada no entra en la huella del texto.** Así los borradores ya hechos siguen valiendo. Se compara aparte al publicar.

## Qué verificar manualmente
- Con el plugin 2.2 en la web, «Publicar en la web» enseña las fotos y el artículo sale con la elegida.

## Pendientes detectados
- Falta probarlo en real con Elementor y Divi: primero hay que poner el plugin 2.2 en las dos webs.
- Portada generada con IA: espera al proveedor de imágenes (Enric).
- WPML y Polylang pueden copiar la portada a las traducciones; deshacer solo repondría una. Sin verificar.
- El catálogo de la tienda va aparte, con su propio protocolo.
