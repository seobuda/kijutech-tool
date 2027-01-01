# Artículos: categoría, enlaces y competencia
**Fecha:** 2027-01-01  
**Rama:** feature/marca-k-portada-categoria  
**Commit:** 8c356064839aca9b0871237e8f76bb4cf272d055

## Qué se construyó
Encargo BRAIN-MARCA, base `23657bf1` (en producción). Construye Opus 5.6. Todo sale de probar la tanda anterior haciendo de Jesús.

- `lib/web/entradas.ts`: elige la categoría (la que más se repite entre los artículos que enlaza), no manda extracto y pasa a «probada».
- `lib/seo/articulos/rules.ts` (`paginasAfines`): si la búsqueda no sale en ningún título, enlaza por las palabras que el texto repite, con dos en común.
- `lib/seo/contenido/rules.ts` (`indices`) y `briefs.ts` (`temasDe`): quien escribe recibe el índice de cada web de la competencia.
- `briefs.ts` (`retryBrief`) y `briefs-panel.tsx`: «Volver a leer la competencia» en un guion que salió sin leer ninguna; «Qué trata cada web».
- Mapa Visual, ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Pruebas en real
| Qué | Web | Resultado |
|---|---|---|
| Crear, publicar, quitar, corregir en WordPress y volver a publicar | decoranwo.com (Elementor) | Bien: [cuadros para dormitorios](https://decoranwo.com/cuadros-para-dormitorios/) |
| Crear, publicar y quitar | muynoni.com (Divi) | Bien; el borrador se tiró para repetirlo con enlaces |
| Foco al cancelar | Brain | Vuelve al botón |
| Guiones tras arreglar la cola | DecoranWo | Leen 2 a 4 webs; antes, 0 |

Fallos encontrados y arreglados aquí: la descripción para Google salía dos veces (el tema escribe el extracto), body pump sin enlaces, todos los guiones con 0 subtemas, un guion vacío no se podía repetir.

## Migraciones aplicadas
Ninguna. El índice se guarda en `seo_briefs.data.references[].indice`.

## Decisiones técnicas tomadas en auto mode
- **Enlaces sin IA:** ensayado con los 135 títulos reales de MuyNoni; los ocho primeros eran pertinentes. Comparar por significado (embeddings) costaría poco, pero mete una llamada de red en cada guardado. Se deja para si esto no basta.
- **Categoría por lo que enlaza:** en MuyNoni forma parte de la dirección, así que no vale la de por defecto. Si la API pública está cerrada, WordPress pone la suya.
- **Índices en vez de relajar la coincidencia de títulos:** con 2-4 webs casi nunca coinciden. Opus sabe unirlos; van cercados como dato no fiable y con la orden de no copiarlos.

## Qué verificar manualmente
- En un guion nuevo, «Qué trata cada web» enseña los índices.
- Un artículo nuevo sale en la categoría de los que enlaza.

## Pendientes detectados
- **Portada**: el plugin no sabe ponerla; sin ella DecoranWo enseña un bloque negro. Va en el plugin 2.2 (pide protocolo de decisión).
- Borrador creado con dirección ocupada: tras publicar y quitar, avisa de «corregido» sin que nadie lo tocara.
- Si cambia la categoría entre un corte y su reintento, podría quedar un segundo borrador (nunca publicado).

**Primera vuelta de revisión sobre `a5ac16e6`:** `auditor-ux` aprobó; `revisor-codigo` aprobó con cambios. Aplicado: el cercado del texto ajeno ya no se puede romper, el mapa dice que la habilidad está probada, una dirección mal escrita no impide crear el borrador y el botón de releer solo sale cuando sirve.

**Plugin 2.2** ([propuesta](../web/habilidades/PLAN-PLUGIN-2-2.md)): la auditoría de Fable la corrige. El plugin ya sube imágenes y lista la biblioteca; basta con una orden para la portada. El catálogo va aparte.
