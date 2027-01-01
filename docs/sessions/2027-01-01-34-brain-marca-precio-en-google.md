# Lo que la tienda le dice a Google
**Fecha:** 2027-01-01  
**Rama:** feature/marca-s-avisos-tienda  
**Commit:** cca12a32103a25aa95bdb7ebafdcbf8245b93aa9

## Qué se construyó
Encargo BRAIN-MARCA, base `d7cca389` (en producción). Construye Opus 5.6.

- **Precio sin IVA para Google** (`lib/web/diagnostico/google.ts`). Cada semana Brain abre tres fichas y compara el precio que ve el cliente con el que lee Google. Avisa si falta el IVA en dos o más.
- **El mismo producto dos veces para Google**, cuando dos plugins escriben sus datos por separado.
- Las dos van a una tarea nueva, «Corregir los datos de producto que lee Google», para una persona.
- **ThinkRank** entra en el aviso de SEO «Dos plugins de SEO a la vez», que ya existía.
- **Nombres:** los trabajos de Brain enseñan el nombre del producto o la categoría, no su dirección.
- **Quién marcó cada punto:** la lista de la tarea dice «Brain ha visto que ya está arreglado» o «Desmarcado a mano: sigue pendiente», sin rojo de error.
- **«Hecho a medida»** ya no se puede escribir si no consta, aunque la ficha lleve medidas.

- **Tareas al día al momento:** cuando Brain acaba de revisar una web, las tareas de SEO se actualizan solas. Antes había que pulsar «Actualizar tareas» o esperar a la pasada diaria. Web avisa por el núcleo (`emitReview`), sin importar SEO.

Mapa Visual: comprobación pasada. Mismo proceso (`web.diagnostico`).

## Comprobado con tiendas reales, solo lectura
| Web | Resultado |
|---|---|
| jlrled.com | Cliente: 5,20 €. Google: 4,30 €. Pasa en las 3 fichas. Firman Yoast SEO y ThinkRank |
| decoranwo.com | Sin avisos: coincide |

Repetido en DecoranWo lo que falló en la tanda anterior: Textil, lámpara de ratán, espejo de roble y cortina. Los cuatro publicados y dados por buenos. El texto de categoría ocupa 278 px en el móvil; antes, unos 460.

## Revisiones
Primera vuelta sobre `140d97b2`, 1 ene 2027:
- `revisor-codigo` (Sonnet 5.6): aprobar, tres bajos. Corregidos los tres.
- `auditor-ux` (Fable 5.2): con cambios, uno medio y cinco bajos. Corregidos el medio y los bajos.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Sin aviso por tener dos direcciones: en la tienda real el canonical ya lo resuelve.
- Retirado un aviso propio de dos plugins de SEO: repetía el que ya da la auditoría de SEO.
- Solo se avisa del precio si la diferencia es justo el 21, 10 o 4 %. Cualquier otra puede ser una oferta.
- Con menos de dos fichas legibles no se abre ni se cierra nada.

## Qué verificar manualmente
- Una tarea de tienda con puntos marcados por Brain.
- Un trabajo de fichas: el título de cada tarjeta es el nombre del producto.

## Pendientes detectados
- Próxima acción: completar marca y código en los datos de WooCommerce desde Brain. Hoy lo pide una tarea.
- Las firmas de All in One SEO, SEOPress y The SEO Framework no se han visto en una web real.
