# Lo que Brain todavía no sabe hacer (2 ene 2027)

Salió de mirar seis webs desde fuera con tres perfiles: técnico, contenido y GEO, y UX y conversión. Regla de Enric (2 ene): cada habilidad se valida con una o dos páginas y se pasa a la siguiente.

## Hecho en las tandas Y, Z y AA
| Habilidad | Qué arregla | Visto en |
|---|---|---|
| `restos` (nueva, en prueba) | Frases de una conversación con una IA y enlaces propios con la etiqueta de ChatGPT | MuyNoni (1 artículo), RFserveis (1 artículo y unas 55 páginas con enlaces) |
| `botones` (nueva, en prueba) | Botones que no llevan a ningún sitio | CentrosDym: 11 de 45 páginas de la muestra |
| `mapa_sitio` (ampliada, en prueba) | Páginas de gracias y de pedido a la vista de Google | MuyNoni y DecoranWo |
| `al_dia` (nueva, en prueba) | Artículos con un año pasado en el título | DecoranWo (13), RFserveis (unos 10), MuyNoni (2) |
| `ocultar` (nueva, en prueba) | Páginas antiguas, copias y páginas de anuncios a la vista de Google | CentrosDym (4). En 1.288 direcciones de cinco webs, ningún aviso falso |

También: formularios con el código a la vista en toda la web, y las páginas que venden se turnan en el diagnóstico semanal.

Se detectan en el repaso de toda la web (`lib/core/crawler.ts`), así que valen también sin plugin.

## Por hacer, sin tocar el núcleo ni el plugin
1. HTML de más de 1 MB: el rastreo ya guarda el tamaño y nadie lo usa. Va con `PLAN-RENDIMIENTO.md`.
2. Formularios sin ningún dato obligatorio: poco valor, para el final. El aviso legal que falta ya se detecta.

## Necesitan la auditoría del protocolo de decisión
1. Quién firma los artículos: hoy Brain hereda el autor de la última entrada.
2. Cookies: se da por bueno el permiso con solo leer `consent default`.
3. Imagen para compartir (`og:image`): necesita el plugin.
4. Arreglar un formulario que enseña su código: [plan](PLAN-FORMULARIO-A-LA-VISTA.md).
5. Pruebas reales de la marca (casos, cifras, certificados) como campo de la ficha del cliente.

## Sin verificar
Que los enlaces con la etiqueta de ChatGPT de RFserveis estén en una plantilla: se deduce de que son los mismos dos en todas las páginas.
