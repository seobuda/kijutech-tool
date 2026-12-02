# Rediseño de Google Ads, tanda 4: la salud de cada cuenta en la Cartera
**Fecha:** 2026-12-02
**Rama:** feature/ads-rediseno
**Commit:** 7401c2cb

## Qué se construyó
- `lib/ads/cartera-health.ts`: regla pura de la salud de una cuenta (Mal · Sin comprobar · Vigilar · Bien) con sus motivos.
- `lib/ads/views.ts`: `PortfolioRow` gana `decideFindings` (abiertos por decidir, sin silenciados ni urgentes) y `paceBand` (la banda del ritmo del motor para hoy).
- `lib/ads/hoy-cartera.ts`: clave de orden `health`.
- `app/(dashboard)/dashboard/ads/cartera/cartera-table.tsx`: columna «Salud» con punto, palabra y motivos; CPL frente al objetivo con color, signo y texto para el lector de pantalla; enlace a Rendimiento en cada cuenta.
- `tests/ads-cartera-salud.test.ts`.
- `docs/ads/REDISENO-ADS.md` §10: la propuesta de la E9 (chat experto) para el protocolo de decisión.
- `docs/ESTADO.md` §6.98, la cabecera y la cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **La Cartera ya era una tabla densa de 13 columnas.** La E8 se limita a lo que faltaba según la guía §5: la salud de un vistazo y el CPL frente al objetivo. No se rehace la tabla.
- **Arreglos del revisor de la E8:**
  - el CPL solo da «Mal» frente al objetivo pactado, con la cuenta comprobada y al menos 10 conversiones (los mismos criterios que la celda y `METRICS.cpl.minBase`);
  - con objetivo provisional, como mucho «Vigilar»;
  - el ritmo, con la banda del motor y solo si la proyección es fiable;
  - los silenciados no cuentan como «por decidir»;
  - la medición sin evaluar da «Sin comprobar».
- **La banda del ritmo usa los umbrales por defecto (`DEFAULT_THRESHOLDS`).** Los umbrales propios de cada cuenta no se leen en la Cartera, para no añadir consultas; la diferencia solo afecta a si sale «Vigilar».

## Qué verificar manualmente
- En la Cartera, que CentrosDym salga con la salud que Eury esperaría y que los motivos (el «?» junto a la palabra) tengan sentido.
- Ordenar por «Salud»: lo peor primero.
- El enlace «Rendimiento» bajo el número de cada cuenta.

## Pendientes detectados
- La salud no distingue las cuentas simuladas: una simulada sin hallazgos sale «Bien».
- La banda del ritmo no usa los umbrales propios de cada cuenta, si los hay.
