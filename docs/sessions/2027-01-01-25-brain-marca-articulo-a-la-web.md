# Del artículo a la web, con el plugin
**Fecha:** 2027-01-01  
**Rama:** feature/marca-j-borrador-plugin  
**Commit:** c5923ec732b388be1b1fdc50398b5adbe73328ca

## Qué se construyó
Encargo BRAIN-MARCA, base `7b1578a0` (en producción). Construye Opus 5.6.

- `lib/core/entradas.ts`: puerto del núcleo para crear, leer, publicar y retirar una entrada. SEO y Web no se conocen.
- `lib/web/entradas.ts`: lo hace con el plugin. Crea el borrador con su descripción para Google, lo publica y mira cómo queda.
- `lib/web/articulo-bloques.ts`: pasa el texto a los bloques del plugin sin perder palabras.
- `lib/seo/contenido/briefs.ts`: usa el plugin si la web lo tiene; si no, la conexión antigua. Publicar, quitar y la pasada diaria.
- `lib/seo/articulos/articulos.ts`, `lib/seo/articulos-actions.ts` y la ficha del artículo: «Publicar en la web», «Comprobar otra vez» y «Quitar de la web», con permiso `seo` en el servidor.
- Mapa Visual, ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna. Lo del plugin se guarda en `seo_briefs.data.wpPlugin`.

## Decisiones técnicas tomadas en auto mode
**Decisión (protocolo).** Puntos de vista: arquitectura (un puerto, no un módulo que importa a otro), SEO (nada se mide si Google no puede verlo) y quien lo usa (un botón, viendo antes qué se publica).

| Alternativa | Por qué no |
|---|---|
| Pedir la contraseña de aplicación en cada web | Trabajo humano en cada cliente y una segunda llave, teniendo ya el plugin |
| Hacerlo como habilidad del motor de trabajos | Una segunda cola y otra revisión para un texto ya revisado |
| No hacer nada | Jesús copia y pega cada artículo |

**Auditoría (Fable 5.2):** la hipótesis vale con cinco correcciones, todas aplicadas:
1. La clave de la petición lleva el resumen de lo que se envía.
2. Si ese borrador se borró, se crea otro.
3. La pasada diaria tampoco mide una página que no se ve bien.
4. Se publica solo lo que se acaba de ver; si cambió en WordPress, se dice.
5. Antes de publicar se pregunta por la portada, y se puede volver a borrador.

Otras:
- Web en pausa o apagada: se dice el motivo y no se prueba por la conexión antigua.
- Un texto para una página que ya existe no se publica aparte.
- Las tablas pasan a lista «Columna: valor»: el plugin 2.1.4 no tiene tablas.
- Nace «en prueba»: solo webs de prueba hasta pasar su ensayo real.

**Primera vuelta de revisión sobre `22028521`:** `auditor-ux` y `revisor-codigo` aprobaron con cambios; todos aplicados:
- El foco vuelve al botón al cancelar; los avisos dicen qué hacer.
- Dirección ocupada en WordPress: se crea con una libre.
- Con el borrador puesto por Brain no se redacta otro encima.
- Si lo corrigen estando publicado, se dice al volver a publicarlo.
- El título de una tabla no se pierde; las comillas de WordPress no cuentan como título distinto.

## Pruebas en real (MuyNoni, haciendo de Jesús)
- Segundo trabajo del piloto, «Arreglar 5 páginas que dan error»: 3 cambios aprobados y comprobados en la web pública; descartado el cuarto, que dejaba una frase suelta en 15 páginas. Ahora `rotas` avisa cuando el enlace es la frase entera.
- «Datos del negocio» pedía calle y teléfono a una revista: ahora dice cómo indicar que no tiene local.

## Qué verificar manualmente
- En un artículo listo de una web de prueba: crear el borrador, publicarlo, abrir la página y quitarlo.

## Pendientes detectados
- La entrada nueva va a la categoría por defecto de WordPress y sin portada.
- Tablas en el plugin (versión 2.2).
- Ensayo real en DecoranWo (Elementor) y MuyNoni (Divi).
- Revisión: la del registro de Brain, sobre el commit que se publica.
