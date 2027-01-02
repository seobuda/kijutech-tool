# Lo que está bien así deja de pedirse
**Fecha:** 2027-01-02  
**Rama:** feature/marca-r-bien-asi  
**Commit:** 0696e67c  

Encargo BRAIN-MARCA. Base: 6142fe75. Construye Opus 5.6. Sale de trabajar la tarea «Corregir el canonical» en muynoni.com: se quedaba en el 83 % para siempre. Brain decía que 7 páginas estaban bien como estaban, la persona pulsaba «Entendido» y la tarea las seguía pidiendo.

## Qué se construyó
- `lib/web/habilidades/tipos.ts` y `lib/web/runs/motor.ts`: una habilidad puede decir que la página está bien como está (`bien`), que no es lo mismo que «no procede». El aviso del trabajo lo cuenta aparte, con su motivo.
- `lib/seo/tareas/ejecucion.ts`: al aceptarlo una persona, el punto queda marcado y el aviso de Salud web pasa a «aceptado» con ese motivo. No vuelve en la siguiente auditoría. Si se deshace el trabajo, el aviso se reabre.
- `lib/seo/tareas/comprobar.ts`: lo que una persona aceptó o descartó ya no cuenta como fallo al comprobar la tarea.
- Lo usan `canonical` (variantes, listados y copias), `categoria` y `ficha_producto` (cuando el texto ya sirve).
- `coletilla`: no dice «la plantilla ya está bien» si el nombre largo está tecleado en otra plantilla; «Queda 1»; una dirección mal escrita no rompe la vista.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Solo se acepta el aviso si la habilidad lo dice expresamente y una persona pulsa. Brain no cierra avisos por su cuenta.
- Imágenes sin texto y teléfonos sin enlace quedan fuera: el aviso es por página y aceptarlo taparía un fallo nuevo en la misma página. Tampoco una página oculta a Google con otro canonical: puede estar oculta por error.

## Qué verificar manualmente
- MuyNoni → «Corregir el canonical de 40 páginas» → «Que lo haga Brain · 7 páginas» → «Entendido»: la tarea queda terminada.

## Pendientes detectados
- Un aviso aceptado no se reabre si después esa página señala a otra distinta. Se puede reabrir a mano en Salud web.
