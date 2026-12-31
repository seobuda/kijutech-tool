# Brain ejecuta y comprueba; la persona revisa

**Fecha:** 30 dic 2026. **Decisión de Enric:** todo lo que pueda hacer la IA lo hace Brain con un botón, lo comprueba y queda
pendiente de revisar por el responsable. Protocolo para toda la plataforma, empezando por SEO y webs.
Plugin: [PROTOCOLO-CONECTOR-2.md](PROTOCOLO-CONECTOR-2.md).

## 1. Qué se decidió
- Jesús lleva SEO y webs: rol `responsable_seo` (permiso `seo`). No toca usuarios, claves generales ni borra webs.
- En cada tarea, «Que lo vea Enric»: la tarea pasa a quien dirige, con aviso. Al contestar, vuelve.
- La estrategia se analiza y se propone sin web conectada, pero no se pone en marcha.
- El estreno es en una web de la agencia. Ninguna web de cliente sin pedirlo.

## 2. Alternativas
| Opción | Por qué no |
|---|---|
| Un bucle dentro de la acción actual | No se puede reanudar si se corta a mitad |
| Motor genérico en el núcleo | Tablas en el núcleo para un solo módulo; choca con las reglas de Ads |
| Manejar el panel de WordPress con un navegador | Lento, frágil y obliga a guardar contraseñas |
| **Contrato en el núcleo, motor en Webs, plugin propio** | **Elegida** |

## 3. Piezas
- `lib/core/executions.ts`: el contrato. Un módulo pide, otro hace. Si el que hace falla, quien pide sigue igual.
- `lib/web/runs/`: motor, recetas, reglas, IA y cliente del plugin.
- `lib/seo/tareas/ejecutor.ts`: quién hace cada tipo de tarea. Ninguno puede faltar (hay prueba).
- `lib/seo/tareas/ejecucion.ts`: prepara el pedido y escucha cómo va.

## 4. Datos (migración 0127, aditiva)
`web_runs` (un trabajo) y `web_run_items` (una página). `web_sites` gana proyecto, interruptores y lo que declaró el plugin.
`seo_tasks` gana la referencia y el estado del trabajo.

## 5. Recetas
| Receta | Cuándo se mira |
|---|---|
| Enlaces, quitar «nofollow», títulos y descripciones, encabezados, textos de imágenes | Después de publicar |
| Redirigir, direcciones rotas, retirar, mejorar textos | Antes de publicar |

Una dirección rota solo se redirige si hay una página publicada claramente parecida (dirección y título, sin IA). Con dos
iguales de parecidas, o ninguna, decide una persona. Nunca a la portada.

La IA solo escribe texto; el código decide si vale. Una cifra, precio, teléfono, correo o promesa que no esté en la web o en la
ficha se rechaza. Enseñar un trabajo nuevo a Brain es añadir una entrada en `recetas.ts` y su línea en `ejecutor.ts`.

## 6. Cómo no se rompe nada
1. Una página cada vez. Antes de cambiarla se cuenta su texto; después se abre desde fuera.
2. Página rota o con textos perdidos: se deja como estaba y se para.
3. Se para también con tres fallos seguidos, dos de las cinco primeras, o la web sin contestar tres veces.
4. Cada petición lleva una clave: repetirla no escribe dos veces.
5. Si alguien edita la página entre medias, no se pisa. Si ya había visto bueno, no se sustituye por otro texto.
6. Se deshace por página o entero. Lo editado después por otra persona no se toca y se dice.
7. Interruptores: todos los trabajos, por web y por tipo. Apagar para también lo que está en marcha; deshacer se puede siempre.
8. Va con menos prioridad que SEO, de uno en uno, con tope de IA de 2 $ por trabajo y 5 $ al día.
9. A las 24 horas y cada semana durante un mes se mira si sigue puesto.

## 7. Revisión
Lo dudoso arriba y cinco páginas al azar. Al darlo por bueno, la tarea se cierra y SEO la comprueba por su cuenta: es una
segunda mirada independiente.

## 8. Qué no hace todavía
Páginas nuevas, unir páginas, menús, datos estructurados, idiomas, capturas de pantalla y la versión por audio. Las tablas y el
contrato ya los admiten (`variants`, `origin_kind = audio`, `run_at`, `revert_at`).

## 9. Auditoría del diseño
La auditoría independiente pidió, y se hizo: comparar en el plugin que solo cambie lo pedido, clave de firma fuera del servidor,
aprobación ligada a lo enseñado, turno con caducidad, fechas programadas desde la primera migración, y que los cambios de Brain
no salten como avería en la vigilancia de SEO.
