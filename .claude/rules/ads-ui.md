---
paths:
  - "app/(dashboard)/dashboard/ads/**"
  - "app/*/dashboard/ads/**"
---

# Pantallas de Google Ads: antes de cambiar una

Estás tocando una pantalla del módulo Google Ads. Esto orienta; no sustituye a `CLAUDE.md`.

1. **Clasifica el cambio**: menor (un texto, un orden, una columna), medio (una sección, un filtro, un estado) o mayor
   (pantalla o pestaña nueva, navegación, reorganizar varias pantallas, avisos). Si dudas, el mayor.
2. **Cualquier texto visible**: skill `contenido-interfaz`. La lectora es experta en PPC; presupuesto de ≤ 150 palabras de
   prosa por vista, ≤ 60 sobre el pliegue, ninguna frase de 25 o más; lo didáctico, plegado; la honestidad, con estados
   visuales y no con frases repetidas.
3. **Cualquier cambio de aspecto**: skill `diseno-visual` (escala 24 / 15-14 / 14 / 12 px, ningún `text-[Npx]` nuevo,
   ninguna mayúscula decorativa, letra pequeña en ≤ 25 % de las palabras, tarjetas sin anidar).
4. **Medio o mayor: primero la skill `/arquitecto-producto`** (`planificar` o `diseñar`): inventario, qué se quita,
   punto focal y presupuesto de atención. En los mayores, el agente `arquitecto-producto` (Fable) revisa el diseño antes
   de construir.
5. **Dónde va cada cosa**: `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`. Las secciones generales, en la columna global; los
   apartados de una cuenta, en sus pestañas. Nunca otra columna ni otro tema (`CLAUDE.md`). Si añades, quitas o mueves una ruta, actualiza su
   tabla en el mismo cambio: `tests/ads-ux-navegacion.test.ts` lo comprueba.
6. **Cómo se construye**: `docs/ads/PATRONES-UI-ADS.md`. Piezas de `components/ui/` y de esta carpeta antes que copias;
   formato de `lib/ads/format.ts`; palabras de `lib/ads/glossary.ts`; solo tokens de color.
7. **Antes de fusionar cualquier cambio, también menor**: skill `auditoria-ux` (subagente aislado, con el diff en un archivo,
   la lista de archivos, los criterios y las mediciones, sin el razonamiento del diseño), además de `revisor-codigo`. Si es
   medio o mayor, antes la skill `revision-visual` (capturas y medición en navegador, o declarar qué no se pudo ver).
8. **No toques** sin aprobación de Enric: `components/` compartidos, `app/globals.css`, `components/app-shell/**`,
   otros módulos, dependencias ni Docker.

9. **Apunta la lección** (pedido de Enric, 12 dic 2026): toda mejora de diseño o de texto en Ads que valga para otras
   pantallas va a `docs/diseno/APLICAR-AL-RESTO.md` («Lecciones» y, si toca, «Pendiente en el resto»).

Si el cambio es solo de lógica (`lib/ads/**`) y no cambia lo que se ve, esto no aplica.
