# Lo aprendido con una web real
**Fecha:** 2027-01-02  
**Rama:** feature/marca-l-web-real  
**Commit:** a07e3fe5

Encargo BRAIN-MARCA. Primer análisis completo de una web ajena con tráfico (solo lectura) y MuyNoni con Search Console. Construye Opus 5.6. Sale junto a [Salir en las IA y conseguir enlaces](2027-01-02-00-brain-marca-ia-y-enlaces.md).

## Qué se construyó
- `salud-panel.tsx` y `salud/view.ts`: cada problema de Google dice su búsqueda. En la canibalización, qué páginas se turnan.
- `expediente/rules.ts` (`brandTokens`): reconoce la marca acortada o partida («kid land» en «Kidlandpark»). Antes inflaba los clics posibles.
- `mapa/mapa.ts`: la marca no lleva palabras del oficio y sus búsquedas ya no cuentan como páginas que compiten.
- `salud/audit-rules.ts` (`deWordPress`): «Hello world» se propone retirar. A los listados que WordPress pone solo no se les pide título ni texto.
- `metodologia/rules.ts`: «en preparación» solo cuando de verdad ha empezado.

## Migraciones aplicadas
Ninguna en esta rama. La tanda lleva `0133_enlaces.sql`.

## Decisiones técnicas tomadas en auto mode
- La marca acortada solo vale si lo que se quita es una coletilla conocida y lo que queda no es una palabra del oficio. Lo demás se escribe en «Otros nombres» de la ficha.

## Qué verificar manualmente
- Kidland → Salud web: las búsquedas con nombre y sin las de marca, tras «Volver a auditar».

## Pendientes detectados
- «Posible web pintada con JavaScript» puede avisar de una portada que solo lleva imágenes.
- Las horas contratadas frenan todo el análisis inicial. Es una decisión de Enric: no se ha tocado.
