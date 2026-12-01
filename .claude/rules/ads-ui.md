---
paths:
  - "app/(dashboard)/dashboard/ads/**"
  - "app/*/dashboard/ads/**"
---

# Pantallas de Google Ads: antes de cambiar una

Estás tocando una pantalla del módulo Google Ads. Esto orienta; no sustituye a `CLAUDE.md`.

1. **Clasifica el cambio**: menor (un texto, un orden, una columna), medio (una sección, un filtro, un estado) o mayor
   (pantalla o pestaña nueva, navegación, reorganizar varias pantallas, avisos). Si dudas, el mayor.
2. **Medio o mayor: primero la skill `/arquitecto-producto`** (`planificar` o `diseñar`), que empieza por el inventario de lo
   que ya existe. En los mayores, el agente `arquitecto-producto` (Fable) revisa el diseño antes de construir.
3. **Dónde va cada cosa**: `docs/ads/ARQUITECTURA-INFORMACION-ADS.md` (mapa de rutas y decisiones). Si añades, quitas o
   mueves una ruta, actualiza su tabla en el mismo cambio: `tests/ads-ux-navegacion.test.ts` lo comprueba.
4. **Cómo se construye**: `docs/ads/PATRONES-UI-ADS.md` (patrones, antipatrones y lista de control). Piezas de
   `components/ui/` y de esta carpeta antes que copias; formato de `lib/ads/format.ts`; palabras de `lib/ads/glossary.ts`;
   solo tokens de color.
5. **Antes de fusionar**: el agente `auditor-ux` sobre las pantallas que cambia la rama (con la lista de archivos y los
   criterios, sin el razonamiento del diseño), además de `revisor-codigo`.
6. **No toques** sin aprobación de Enric: `components/` compartidos, `app/globals.css`, `components/app-shell/nav.ts`,
   otros módulos, dependencias ni Docker.

Si el cambio es solo de lógica (`lib/ads/**`) y no cambia lo que se ve, esto no aplica.
