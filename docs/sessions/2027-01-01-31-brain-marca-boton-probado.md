# Botón de contacto, probado en real, y propuestas que no se repiten
**Fecha:** 2027-01-01  
**Rama:** feature/marca-p-conversion  
**Commit:** 8ea2b3188508f8038e49960bf400a4c4c1561359

## Qué se construyó
Encargo BRAIN-MARCA, base `e1113d4f` (en producción). Construye Opus 5.6.

**Prueba real de `boton_contacto`** con números ficticios
- muynoni.com (Divi): sin número en la web, se niega y dice por qué. Con él, sale en todas las páginas y se deshace entero.
- decoranwo.com (Elementor): igual, con WhatsApp y el color de la web. Avisa de que hay algo en esa esquina. Se deshace entero.
- Pasa a «probada».

**Lo que enseñó la prueba, arreglado**
- Plugin 2.3.1: el botón tapaba el sello de reCAPTCHA. Si lo hay, sube. El azul que Divi trae de fábrica ya no se toma por color de la marca.
- `lib/web/habilidades/conversion/boton_contacto/`: si la portada no lleva el número, lo busca en la página de contacto.
- `webs/trabajos/[id]/trabajo.tsx`: las fotos de antes y después se abren por el final cuando el cambio va fijo al pie.
- `lib/web/habilidades/comun/telefonos.ts`: los números dentro de un comentario no cuentan.

**Propuestas de artículos**
- `lib/seo/inventario/rules.ts`: proponía «ideas habitación bebé» el mismo día en que se publicó ese artículo. Ahora mira también los artículos aprobados, y «ideas» no cuenta como tema.

**Como Jesús en DecoranWo**
- «Actualizar el mapa»: de 244 a 141 artículos, que son los que hay.
- «Habitación infantil»: de 0 a 3 enlaces internos. Publicado sin portada, porque en la biblioteca no hay ninguna foto que encaje. Es la cuarta página nueva del mes.

Mapa Visual: comprobación pasada.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El número ficticio fue el 900 000 000 y el 600 000 000**, y estuvieron puestos unos minutos.
- **Si queda una sola palabra, «ideas» sí cuenta.** «Ideas salón» es un tema; «salón» es media web.

## Qué verificar manualmente
- Actualizar el plugin a 2.3.1 en las dos webs y repetir el botón en DecoranWo: no debe tapar el sello.
- «Actualizar el mapa» en DecoranWo: se van las dos propuestas repetidas.

## Pendientes detectados
- Google recorta la foto en páginas muy largas y el botón del pie no sale en ella.
- Mientras espera la foto de «antes», hasta tres minutos, la pantalla solo dice que se está publicando.
