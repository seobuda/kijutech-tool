# Competencia con los temas ordenados
**Fecha:** 2027-01-01  
**Rama:** feature/marca-e-competencia  
**Commit:** dd1c8c8216907ac9d38d2d660f66a685a8a2e72d

## Qué se construyó
Encargo BRAIN-MARCA, base `36865b4b`. Construye Opus 5.6.

- `lib/seo/competencia/competencia.ts` y `rules.ts`: en una web por temas se busca lo más buscado de cada tema que Brain ha marcado como propio. Lo propuesto que ya no sale se retira, y vuelve si reaparece.
- `lib/seo/mapa-actions.ts`: la decisión de una persona quita la marca de retirada.
- `palabras/page.tsx` y `palabras-panel.tsx`: no se enseña lo retirado; las webs directas van antes que los directorios.
- `lib/core/clients.ts`: el texto de la ficha que leen los agentes no incluye lo descartado.
- Mapa Visual (`seo-competencia`), ESTADO y SEGUIMIENTO al día. La comprobación del mapa pasó.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Retirar en la base y no al pintar.** La revisión vio que filtrar solo la lista descuadraba los recuentos del resumen y la metodología.
- **Con alguna búsqueda caída no se retira nada**: no se sabe si la web ha dejado de salir.

## Pruebas en real (MuyNoni y DecoranWo, haciendo de Jesús)
- Competencia en MuyNoni con la versión anterior: 13 búsquedas, 0,076 $, 9 webs. Poco útiles: se buscó «nutrición parenteral» y otras que Brain ya había apartado. De ahí este cambio.
- Direcciones rotas en DecoranWo, trabajo `c5f2cc7f`: 3 arregladas y `/servicios/` a mano. Deshacer una sola devolvió su enlace sin tocar las otras. Elegir destino a mano creó la redirección 301. Comprobado desde fuera.

## Qué verificar manualmente
- SEO → proyecto → Contenidos → Palabras y temas → Competencia: «Buscar competencia» trae webs del mismo tipo que la del cliente.

## Pendientes detectados
- Repetir la búsqueda en las dos webs con esta versión.
- Con dos webs del mismo cliente, una puede retirar un dominio que la otra sigue viendo; vuelve al buscar en la otra.
- La pestaña Competencia de la ficha del cliente enseña también lo descartado (ya era así).
- Revisión: `revisor-codigo` (Sonnet 5.6), dos vueltas; la segunda aprobó `ba78f53d`. El último commit se revisa aparte.
- Diseño (`auditor-ux`, Fable 5.2, aprueba `2501c514`), dos bajos: sección vacía sin frase si alguien borra en la ficha todo lo encontrado; «N retiradas porque ya no salen» junto a la última búsqueda.
