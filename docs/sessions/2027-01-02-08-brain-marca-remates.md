# Brain remata los títulos sueltos
**Fecha:** 2027-01-02  
**Rama:** feature/marca-q-remates  
**Commit:** fc7de2a5  

Encargo BRAIN-MARCA. Base: 8f232330. Construye Opus 5.6. Sale de acortar los títulos en muynoni.com: 28 de 29 bien. La que faltaba tenía su propio título en Yoast, y volver a pedirlo no la arreglaba.

## Qué se construyó
- `lib/web/habilidades/contenido/coletilla/habilidad.ts`: si la plantilla ya está bien, cambia el título de las páginas que lo llevan escrito a mano. Hasta diez por vez, con su vista previa y deshacer.
- `lib/seo/tareas/web-brain.ts` y `ejecucion.ts`: el encargo lleva solo las páginas que siguen mal, aunque quede una.
- Textos de la revisión de la tanda P: el aviso del H1 ya no nombra una tarea que puede no existir; en Posiciones, «Mapa» vuelve a ser solo el de Google.
- `tests/ads-avisos-llegan.test.ts`: fallaba siempre entre las 03:10 y las 06:30 y no dejaba publicar de madrugada. Ya no depende de la hora.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Los títulos propios no se cambian en la primera pasada: con la plantilla sin arreglar no se sabe cuáles son propios sin leer una a una.

## Qué verificar manualmente
- MuyNoni → tarea «Acortar la coletilla»: «Que lo haga Brain · 1 página» propone el de `/corporal/quieres-eliminar-la-celulitis-…`.

## Pendientes detectados
- Si un cliente cambia de nombre y vuelve al anterior, esa marca hay que añadirla a mano en Posiciones.
