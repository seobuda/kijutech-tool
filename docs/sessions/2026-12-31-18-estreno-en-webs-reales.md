# Estreno de «Que lo haga Brain» en dos webs reales de la agencia
**Fecha:** 2026-12-31  
**Rama:** fix/estreno-webs  
**Commit:** 3a59920e

## Qué se construyó
Pruebas con los botones de Brain en producción (`03126151`, plugin 2.0.1) sobre muynoni.com (Divi 4) y decoranwo.com (Elementor), como lo haría el responsable de SEO: conectar, auditar en Salud web, aprobar en Arreglos, «Que lo haga Brain», mirar la web y deshacer.

| Trabajo | Web | Resultado | Deshacer |
|---|---|---|---|
| Descripciones (3 páginas) | DecoranWo | 3 de 3, visibles también con caché | Igual que antes |
| Enlace interno con frase nueva | MuyNoni | 1 de 1 | Igual que antes |
| Ampliar textos | MuyNoni | Publicado con el estilo de la página; avisó de un texto en un módulo oculto | Igual que antes |
| Un solo H1 (3 páginas) | DecoranWo | 0 de 3: fallo de Brain, corregido aquí | No tocó nada |
| Enlace y textos en páginas de Divi 4 con bloques | MuyNoni | No las editaba: fallo del plugin, corregido aquí | No tocó nada |

Arreglos:
- `class-v2-objeto.php`, `class-schema.php`: `wp:divi/placeholder` es Divi 4, no Divi 5.
- `class-v2-html.php`: esa envoltura no cuenta como bloque; lo nuevo se inserta donde toca.
- `lib/web/runs/recetas.ts`, `motor.ts`, `rules.ts`: el H1 se decide con la página pública; un H1 ajeno que no es el título nunca hace bajar el bueno; solo se trabaja con textos visibles; una página de otro editor se dice sin gastar IA; los datos que faltan salen cortos.
- `lib/seo/plan/plan.ts`, `plan-actions.ts`, `tareas.ts`: al aprobar, la tarea aparece ya, a nombre de quien se eligió y con el número real de páginas.
- `seo-nav.tsx`: con varios proyectos del mismo cliente se ve el nombre del proyecto. `webs/conectar`: «Añadir una web», que al terminar vuelve a conectarla. `trabajo.tsx`: textos correctos tras deshacer.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Se probó con «Salud web» y no con «Empezar análisis», que gasta más.
- Los encargos de prueba van a la lista «Pruebas Kiju», a nombre de Enric.
- Si menos de la mitad de los textos coincide con la página pública, no se filtra ninguno: el dudoso es el método.
- El H1 «0 comentarios» de MuyNoni lo pinta la plantilla: se deja a una persona.

## Qué verificar manualmente
- Actualizar el plugin a 2.0.2 en las dos webs y repetir H1, Divi con bloques y texto de imágenes.

## Después de publicar
Publicado `6303081e` (16 de 16, 0 errores). Plugin 2.0.2 en las dos webs. Repetido y deshecho: H1 2 de 3, enlace en Divi con bloques 1 de 1, títulos 2 de 2. Las imágenes de MuyNoni están en Google: quedan a mano. Sin Search Console, Brain no propone retirar ni redirigir artículos.

## Pendientes detectados
- BRAIN-EJECUTA. Base `03126151`. Construyó Opus 5.6. `revisor-codigo` (Sonnet) y `auditor-ux` (Fable) aprobaron `79081175`; sus mejoras están en `3a59920e`.
- Sin probar en una web real: redirecciones, retirar páginas, títulos y texto de imágenes.
- «Ampliar el contenido» propone páginas que no lo necesitan (pago, pedido fallido, contacto).
- Con el mismo H1 de plantilla en 40 páginas, Arreglos debería proponer una sola tarea.
