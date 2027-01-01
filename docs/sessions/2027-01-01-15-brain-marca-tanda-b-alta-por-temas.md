# Marca entera, tanda B: alta de una web por temas, vivida como Jesús
**Fecha:** 2027-01-01  
**Rama:** feature/marca-b-alta  
**Commit:** ver el registro de Brain (rama desde 4651c3c9)

Encargo: BRAIN-MARCA. Base: `4651c3c9`, en producción. Construye Opus 5.6.

## Qué se construyó
Recorrí en producción el alta de decoranwo.com como lo haría Jesús. Cada fallo que salió está arreglado aquí:

- **Dieciséis artículos que eran seis.** La estrategia proponía «Deco habitación matrimonio», «Decoración habitación matrimonio» y «Dormitorios modernos matrimoniales» por separado. `lib/seo/demanda/agrupar.ts` y `agrupar-rules.ts` juntan las búsquedas que se responden con la misma página, dicen si ya la hay y si pegan con la web.
- **«Sin página en la web: 100 búsquedas», y sí las tenía.** `buscaPagina` empareja cada búsqueda con su página por el título o el H1.
- **Competencia: «google.com».** Los bloques de Google ya no cuentan. Una web de temas busca lo que la gente escribe de cada tema, y no compite con los negocios del mapa.
- **Demanda de otros.** Quien busca «sombrillas en leroy merlin» quiere Leroy Merlin: fuera.
- **Dos nombres confirmados a la vez.** Al confirmar una versión de un dato, la que dice otra cosa vuelve a estar por confirmar.
- **Temas en mayúsculas y «Consejos» o «Tendencias» como temas.**
- **Piloto.** Un tipo de trabajo apagado en una web se intenta una sola vez por vuelta.
- **Tienda.** Ficha, categoría y agotados pasan a probadas: publicadas, miradas y deshechas.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
**Cómo juntar búsquedas en temas.** Tres miradas: SEO (canibalización), datos (coste) y quien usa la pantalla (títulos que se entiendan).

| Alternativa | Por qué no, o por qué sí |
|---|---|
| Dejarlo una a una | Crea páginas que compiten entre sí |
| Palabras en común | No une «habitación» con «dormitorio» |
| Vectores de significado | Unen sinónimos, pero no dicen si encaja, si ya hay página, ni ponen título |
| Comparar los diez primeros de Google | Muy fiable, pero cuesta una búsqueda por frase y tampoco juzga si encaja |
| **Una llamada corta a la IA** | Hace las tres cosas de una vez. El código comprueba cada número |

Se guarda en el expediente, en un campo que no se enseña: sin tabla nueva. Si la IA falla, todo sigue una a una. Coste sin medir todavía.

**Hipótesis por comprobar:** que la agrupación acierta con las 97 búsquedas reales de DecoranWo.

## Revisión de la primera entrega (230da7d2)
`revisor-codigo` (Sonnet 5.6) y `auditor-ux` (Fable 5.2): aprobar con cambios. Arreglado:
- Las búsquedas que Brain no ha ordenado siguen contando una a una. Una respuesta que deja fuera más del 30 % se descarta.
- Se vuelve a ordenar cuando aparecen o desaparecen páginas, y una página que ya no está no cubre nada.
- En un negocio de servicios, un artículo no responde a quien quiere contratar.
- Una cadena no se filtra si el cliente trabaja con ella.
- Teléfonos, perfiles y direcciones se suman: confirmar uno no suelta otro.
- El panel va por temas, con «Sí es para esta web» para corregir a Brain y «Deshacer» al descartar.

Segunda vuelta (da8158ab): diseño, aprobar; código, aprobar con cambios. Arreglado: no se vuelve a pagar por búsquedas ya vistas ni porque cambien las páginas más visitadas. Queda a propósito que, si la IA asigna un artículo a una búsqueda de contratar, vale su criterio.

Mapa Visual actualizado y comprobado.

## Qué verificar manualmente
- Palabras y temas → Demanda: grupos «Ya tienen página» y «No son para esta web».
- Estrategia: un artículo por tema, con título en castellano correcto.

## Pendientes detectados
- MuyNoni cuelga del cliente «Kijutech»: necesita su propio cliente de pruebas.
- El nombre de la web se toma del título entero («Revista de Belleza… | MuyNoni»).
- «Lo que ha entendido · 0 puntos» en el contexto.
- Temas de una sola palabra («Facial», «Piel») dan búsquedas muy abiertas.
