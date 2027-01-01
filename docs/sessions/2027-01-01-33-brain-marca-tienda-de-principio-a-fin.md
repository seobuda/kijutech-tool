# La tienda, del aviso a la web, probada de principio a fin
**Fecha:** 2027-01-01  
**Rama:** feature/marca-r-tienda-y-cierre  
**Commit:** 88506cd931c0513822b64d8160e356d780ff4208

## Qué se construyó
Encargo BRAIN-MARCA, base `ce480c70` (en producción). Construye Opus 5.6.

- **Salud web** enseña los avisos de la web conectada: contacto, tienda y mantenimiento. Antes el mensaje mandaba allí y no salían. Una sola lista de orígenes para verlos, decidirlos y proponerlos: `lib/seo/salud/origenes.ts`.
- **La tarea** dice el nombre del producto o de la categoría, no su dirección (`lib/seo/tareas/tareas.ts`).
- **La fecha** elegida al crear el encargo llega a la tarea (`lib/seo/plan/plan.ts`, en `evidence.fecha`).
- **Lo ya arreglado se marca solo** en la lista (`marcasSolas`, `lib/seo/tareas/rules.ts`). Si vuelve a fallar se desmarca. Lo que dice una persona no se toca.
- **Lo aprobado va primero.** Preparar un trabajo largo cede el paso a lo que una persona ya aprobó en esa web (`lib/web/runs/motor.ts`).
- **45x45 y 45×45 son lo mismo.** WordPress cambia la x, las comillas y los guiones al enseñarlos, y Brain creía que su texto no se veía (`sinAdornos`, `lib/web/runs/rules.ts`).
- **Medidas:** si la ficha dice «45 cm», el texto puede hablar de medidas.
- **Categorías más cortas,** de 50 a 90 palabras: con tres párrafos, en el móvil escondían los productos.
- Fichas y categorías: un intento más y, si no salen, sitio para dar el dato que falta.

Mapa Visual: comprobación pasada. No cambia ningún proceso.

## Como Jesús, en DecoranWo
| Trabajo | Resultado |
|---|---|
| Avisos de tres productos arreglados a mano | De 49 a 47 cosas por mejorar: se cierran solos al revisar. El tercero sigue porque no tiene foto |
| Presentar 5 categorías | 4 publicadas y revisadas. Textil se deshizo sola por la x de 45x45: arreglado en esta tanda |
| Describir 14 productos | 6 publicados y revisados, sin nada inventado. 5 piden datos porque la ficha está casi vacía. 3 no salieron: dos por la palabra «medida», ya arreglado |
| Examen con IA de categoría y ficha | 12 de 12. Una pasada anterior, con dos intentos, dio 11 de 12 |

Coste del examen: de 0,01 a 0,03 $ por página.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La fecha va en `evidence` de la propuesta, sin columna nueva.
- Ceder el turno solo tras hacer una página, y solo si el otro trabajo no está ya en la cola: así ninguno se queda parado.
- Si una persona desmarca algo que marcó Brain, queda como pendiente y no se vuelve a marcar.
- **Revisiones** del commit 10b17110. `revisor-codigo`, Sonnet 5.6: corregir. `auditor-ux`, Fable 5.2: aprobar. Arreglado: los botones de Salud web no admitían los avisos nuevos, la marca sola pisaba lo de una persona, y el nombre del grupo.

## Qué verificar manualmente
- Salud web de DecoranWo: grupo «Lo que Brain ve en la web conectada».
- Un encargo nuevo con fecha: la tarea la lleva.

## Pendientes detectados
- Próxima acción: repetir Textil y los tres productos que no salieron, ya con los arreglos publicados.
- El título de cada página en un trabajo de Brain sigue siendo su dirección.
- Salud web enseña la explicación de todos los tipos: con muchos avisos pasa de 150 palabras.
