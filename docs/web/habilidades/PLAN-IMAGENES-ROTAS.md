# Plan · imágenes que ya no se abren

2 ene 2027. Encargo BRAIN-MARCA. **Sin construir: falta la auditoría independiente (Fable) antes de empezar.**

## Qué pasa
Al revisar una tarea en muynoni.com salió una página con dos huecos vacíos donde debía haber fotos. Leídas las dos webs enteras desde fuera:

| Web | Páginas | Imágenes | No se abren |
|---|---|---|---|
| muynoni.com | 173 | 455 | 15, en 6 o 7 páginas: 14 pegadas desde Google Docs (403) y una de un dominio que no contesta |
| decoranwo.com | 158 | 437 | 2, de otras webs (404 y sin respuesta) |

Brain no tiene aviso ni arreglo para esto. Es corriente: quien pega desde Google Docs deja la imagen en Google, y al tiempo caduca.

## Tres puntos de vista
- **SEO:** no es un factor de posición por sí solo. Cuenta porque estropea la página y porque una imagen que no abre no sale en Google Imágenes.
- **Quien visita la web:** es de lo más visible que puede fallar. Un hueco con un icono roto parece una web abandonada. Quitar el hueco ya mejora; una foto que encaje es lo ideal.
- **Seguridad y cuidado del contenido:** quitar una imagen borra parte del trabajo de alguien. Un fallo pasajero de la otra web no puede costarle sus fotos a un cliente. Y copiar fotos de otras webs puede no estar permitido.

## Alternativas
| Opción | A favor | En contra |
|---|---|---|
| A. Nada: que lo vea quien revisa | Coste cero | Nadie mira 300 páginas. Ya llevaba años así |
| B. Solo avisar | Poco trabajo, ningún riesgo | Deja a Jesús el trabajo a mano, contra el protocolo de Brain |
| **C. Avisar y quitar el hueco, con vista previa** | Lo hace Brain, se deshace entero | Necesita una operación nueva en el plugin |
| D. C y además poner otra foto | El mejor resultado | Falta el proveedor de imágenes (espera a Enric). Elegir mal una foto es peor que no tenerla |
| E. Copiar a la web las imágenes ajenas que aún se abren, antes de que caduquen | Evita el problema | Derechos de autor: no se sabe de quién son |

**Decisión propuesta: C**, dejando D para cuando haya proveedor de imágenes. De E, solo el aviso informativo «foto guardada en otra web», sin tocar nada.

## Cómo sería
1. **Ver las imágenes al rastrear.** `crawl-extract` apunta las direcciones de las imágenes de cada página (también las de carga diferida), con tope. Va en `facts`, sin migración.
2. **Comprobarlas aparte**, con el mismo trabajo que ya mira los enlaces a otras webs (`lib/seo/salud/externos.ts`): mismas esperas y topes, una petición a la vez por dominio.
3. **Cuándo está rota:** 404, 410 o dominio que no existe, en dos pasadas. Un 403 solo cuenta si es de las direcciones de Google que caducan (`*.googleusercontent.com`) y también en dos pasadas: en las demás webs un 403 suele ser protección contra robots y la gente sí ve la foto.
4. **Antes de quitar**, la habilidad lo vuelve a mirar en ese momento. Si se abre, no toca nada.
5. **Operación `imagen.quitar` en el plugin** (versión siguiente): quita la imagen y lo que solo existe por ella (su párrafo vacío, su bloque, su enlace o su figura). Si el pie de foto dice algo, lo deja a una persona. Con huella, copia previa y vuelta exacta, como las demás.
6. **Siempre se enseña antes.** Nunca la foto principal de un producto, la portada de una entrada, el logotipo ni nada de la cabecera o el pie.
7. Si al quitarla el texto se queda cojo («como se ve en la imagen»), lo avisa como dudoso.

## La decisión, puesta a prueba
- **¿Sirve al objetivo final?** Sí: Brain lo encuentra, lo arregla y Jesús solo mira.
- **¿Qué coste oculto tiene?** Más peticiones a otras webs en cada auditoría. Se limita con el mismo tope de 300 y el orden que ya prioriza lo abierto. Falta medir cuánto alarga una auditoría grande.
- **¿Hay algo que ya tenemos?** Sí: el repaso de enlaces externos, la habilidad `salientes` como molde y la portada que ya sabe poner el plugin.

## Cuándo se da por bueno
- En muynoni.com encuentra las 15 y ninguna que sí se vea. En decoranwo.com, las 2.
- La página queda sin el hueco, con el resto igual, y deshacer la deja idéntica, en Divi y en Elementor.
- Una imagen que vuelve a abrirse entre el aviso y el arreglo no se toca.
- Una imagen que da 403 a los robots pero se ve en el navegador no sale como rota.

## Sin verificar
- Si Google sirve esas imágenes a veces sí y a veces no según desde dónde se pidan.
- Qué devuelve el plugin en los módulos de imagen de Divi cuya foto viene de otra web.
