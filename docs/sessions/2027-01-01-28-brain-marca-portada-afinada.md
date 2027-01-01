# Portada y categoría, afinadas tras usarlas
**Fecha:** 2027-01-01  
**Rama:** feature/marca-m-portada-despues  
**Commit:** 2b1502d3060001290de71e366c0583672a2e7cfb

## Qué se construyó
Encargo BRAIN-MARCA, base `2ca35c53` (en producción). Construye Opus 5.6. Sale de publicar dos artículos haciendo de Jesús.

- `lib/web/entradas.ts`: si ninguna foto lleva la búsqueda, se buscan las palabras que repite el texto y hacen falta dos en común. Si la página admite portada y Brain no lo sabía, pregunta al plugin en ese momento. Más de cien categorías ya no esconden la del artículo.
- `lib/seo/articulos/rules.ts`: `palabrasRepetidas`; los enlaces de un artículo cuentan también los apartados (H2 y H3) de cada página. Al de maceteros le salían tres de escaleras de caracol.
- `piezas-articulo.tsx`: el foco va al primer control, también a la categoría; avisa si se sustituyen varias.

## Pruebas en real de la tanda anterior (plugin 2.2.0 en las dos webs)
| Qué | Resultado, mirado en la web |
|---|---|
| [Habitación del bebé](https://decoranwo.com/decoracion-habitacion-bebe/) (Elementor), con portada elegida en Brain | Portada puesta y en la imagen para redes, una descripción, categoría correcta |
| [Body pump](https://muynoni.com/fitness/body-pump/) (Divi), cambiando Artes Marciales por Fitness | Dirección, migas y categoría en Fitness. Sin portada: deja un hueco |
| «Volver a leer la competencia» en dos guiones | De 0 a 3 webs leídas |

## Enlaces, con las 278 entradas reales de las dos webs
Función real sobre el contenido publicado. El texto de maceteros era un extracto con sus palabras, no el artículo completo.

| Artículo | Propone |
|---|---|
| Maceteros exterior | Espacio exterior y terrazas pequeñas (antes, tres de escaleras) |
| Habitación del bebé | Dos de decorar habitaciones e iluminación |
| Cuadros para dormitorios | Dos de dormitorios |
| Body pump | Dos de ganar músculo y pilates reformer |

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Dos palabras en común al buscar por el texto.** Con una sola, «barra» propondría una barra de labios en una web de belleza.
- **Preguntar al plugin como mucho una vez por minuto** cuando la página admite algo que no consta.

## Qué verificar manualmente
- «Publicar en la web» en un artículo cuya búsqueda no salga en ninguna foto.

## Pendientes detectados
- Tablas: falta verlas en real.
- «Ver grande» en cada foto.
- Las bibliotecas sin texto alternativo ni nombre útil no dan candidatas: depende de la portada generada (proveedor, Enric).

## Revisiones
`revisor-codigo` (Sonnet 5.6) y `auditor-ux` (Fable 5.2) aprueban `74694962`. Lo que encontraron está arreglado: «silla» y «sillas» no casaban al buscar fotos, dos preguntas a la vez al plugin, páginas sin apartados que se quedaban fuera y el aviso de categorías para lectores de pantalla.
