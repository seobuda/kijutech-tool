# Portada y tablas: plugin 2.2
**Fecha:** 2027-01-01  
**Rama:** feature/marca-l-portada  
**Commit:** b1025dfa597503297027149d334c9e704d93657c

## Qué se construyó
Encargo BRAIN-MARCA, base `879a1a84` (en producción). Construye Opus 5.6.

- `class-v21-portada.php` (plugin): `portada.poner` pone, quita y deshace la imagen destacada de entradas y páginas.
- `class-v21-medios.php`: la biblioteca se busca por palabras, con título y miniatura.
- `class-v2-textos.php`: bloque `tabla`.
- `lib/core/entradas.ts` y `lib/web/entradas.ts`: `portadas()` propone hasta seis fotos; `publicar()` pone la elegida y publica en una sola petición.
- `lib/web/articulo-bloques.ts`: la tabla va entera si el plugin de esa web sabe de tablas.
- `piezas-articulo.tsx`: la portada se elige al confirmar «Publicar en la web».
- **Categoría al publicar:** body pump (MuyNoni) cayó en «Artes Marciales», porque ahí están dos de los tres artículos que enlaza. Ahora la categoría se ve al confirmar y se cambia ahí, en la misma petición.
- Protocolo del conector, Mapa Visual y ESTADO al día. La comprobación del mapa pasó.

## Pruebas
- Plugin: las dos baterías antiguas, 764 y 1.242 bien, antes de los últimos cambios en la búsqueda de fotos. La nueva, entera sobre una web limpia: 482 bien y un fallo de la propia prueba (copias hechas en el mismo segundo), arreglado; repetidos copias y portada, 76 bien.
- Búsqueda de fotos en una biblioteca de 30.000 imágenes: 0,27 segundos y unos 15 MB.

## Revisiones, primera vuelta sobre `d24c9380`
`revisor-codigo` (Sonnet 5.6) y `auditor-ux` (Fable 5.2): aprobar con cambios. Aplicado: la búsqueda lee solo los textos que necesita; si la biblioteca no contesta se dice; el foco va a la primera foto; color de selección de la plataforma; cómo cambiar la portada que ya tiene. Sin aplicar: «Ver grande» en cada foto.

**Segunda vuelta sobre `ce6a6595`:** `auditor-ux` aprobó y avisó de que el foco podía perderse; `revisor-codigo` aprobó con cambios. Aplicado: el plugin descarta verticales y GIF antes de puntuar, y el foco espera a que los controles estén activos.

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
