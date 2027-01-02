# Plan · Fotos con la descripción vacía

**Estado:** escrito el 2 ene 2027. Sin auditar y sin construir. Toca el núcleo (`lib/core/crawl-extract.ts`): pasa antes por el protocolo de decisión.

## Qué pasa

La auditoría cuenta las imágenes a las que les **falta** el atributo `alt`. WordPress casi nunca lo quita: si nadie escribió el texto, pone `alt=""`. Ese caso no se cuenta, así que Brain no propone describirlas.

Medido el 2 ene 2027 en páginas públicas, al azar desde el sitemap, sin cabecera, pie, menús, logos, iconos ni miniaturas de menos de 200 px:

| Web | Páginas | Con fotos propias vacías | Fotos | Repetidas en 3 páginas o más |
|---|---|---|---|---|
| muynoni.com | 30 | 22 | 60 | 1 |
| decoranwo.com | 30 | 24 | 49 | 4 |
| jlrled.com | 30 | 13 | 31 | 0 |
| centrosdym.com | 30 | 15 | 42 | 6 |
| rfserveis.com | 30 | 11 | 61 | 5 |
| kidlandpark.com | 10 | 6 | 54 | 2 |

En otra muestra de las mismas webs, solo RFserveis tenía imágenes sin el atributo (4 de 24 páginas). La habilidad `alt` ya describe las dos clases: le falta que alguien le pase las páginas.

## Probado en muynoni.com (2 ene 2027)

Ensayo de la habilidad `alt` en tres artículos elegidos a mano:

- **Cinco fotos de dos artículos:** descritas y publicadas, las cinco correctas y visibles en la web. Ejemplo: «Mujer de espaldas hace yoga sobre una tarima, frente a un volcán nevado entre nubes».
- **El tercero, no:** su foto es la principal del artículo. La pone el tema, no está en el texto, y Brain contesta «las pone el tema». Es la foto más visible de cada artículo.
- **Consecuencia:** para la foto principal hace falta escribir el texto en la biblioteca de medios. El conector ya sabe guardarlo ahí (`poner_alt` en `class-v2-operar.php`), pero solo cuando la imagen está en el contenido. Sería una operación nueva del plugin 2.7.0.

## Tres puntos de vista

- **SEO:** la foto de producto, de local o de trabajo hecho es la que aporta en Google Imágenes. Un adorno no.
- **Accesibilidad:** `alt=""` es correcto en un adorno. Marcarlas todas como fallo sería falso: hay que decir «parece una foto y no está descrita», con gravedad informativa.
- **Coste y operación:** la IA mira cada foto. Hay que empezar por las páginas con visitas y no volver a pagar por las que ya dijo que son adornos.

## Alternativas

| | A favor | En contra |
|---|---|---|
| A. No hacer nada | Sin riesgo | 91 de 160 páginas con fotos propias sin describir y nadie lo sabe |
| B. Contarlo en el diagnóstico de la web (módulo Web) | No toca el núcleo | Mira unas pocas páginas por semana: no ve la web entera |
| C. Que el rastreo apunte las fotos vacías en `facts` y la auditoría decida | Toda la web, sin migración (`facts` ya es jsonb), sin más peticiones | Toca el núcleo; los rastreos viejos no lo llevan |
| D. Leer la biblioteca de medios con el plugin | Arregla la foto una vez para toda la web | Plugin nuevo, y muchas páginas guardan su propia copia del texto |

## Hipótesis: C

0. Se construye junto con [PLAN-IMAGENES-ROTAS.md](PLAN-IMAGENES-ROTAS.md): los dos necesitan que el rastreo apunte las imágenes de cada página. Un solo cambio del núcleo y una sola auditoría.
1. `extractPage` apunta en `facts.mudas` hasta 20 direcciones de imagen con `alt` vacío, sin medida ni consulta. Fuera cabecera, pie, `nav`, `aside`, `data:`, SVG, iconos, logos y anchos declarados de menos de 200.
2. La auditoría quita las que salen en 3 páginas o más: son de la plantilla.
3. Aviso nuevo, `seo.photos_undescribed`, gravedad informativa, técnica `imagenes_alt`. El de ahora no cambia.
4. Las páginas con más visitas primero. Un rastreo sin `facts.mudas` no abre ni cierra avisos.
5. Si la IA dice que son adornos y la persona lo acepta, no se vuelve a pedir (marca `bien`).

## Dudas para la auditoría

- ¿Cumple el objetivo? Sí, si lo que llega a Jesús son fotos. Si llegan adornos, es ruido: hay que medir aciertos en las dos webs de prueba antes de darlo por bueno.
- ¿Coste oculto? El número de avisos sube de golpe en todas las webs. Comprobar el tamaño de tanda y el gasto por web.
- ¿Algo que ya tenemos? La habilidad, sí. Falta saber si `sigueViva` y la comprobación de la tarea entienden el aviso nuevo.

## Sin verificar

- Las cifras usan un filtro aproximado por nombres de clase; no se han mirado las fotos una a una.
- Cuánto cuesta por página con varias fotos en estas webs.
