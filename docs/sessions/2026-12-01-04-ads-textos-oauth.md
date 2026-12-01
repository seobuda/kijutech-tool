# Google Ads · textos al día con OAuth y frase única de seguridad
**Fecha:** 2026-12-01  
**Rama:** fix/ads-textos-oauth (sale de main `2c3d0aca`)  
**Commit:** (ver git log de la rama)

## Qué se construyó
- `lib/ads/glossary.ts`: nueva constante `SAFETY_NOTE` («La herramienta no cambia nada en Google Ads sin que una persona lo confirme.»).
- `ads/page.tsx`: estado vacío y botón llevan a «Conectar con Google» (`/dashboard/ads/ajustes/conexion`); sin «cuenta de servicio» ni «MCC» en los textos; usa `SAFETY_NOTE`.
- `ads/cartera/page.tsx`: estado vacío con el mismo enlace y texto.
- `hallazgos/[findingId]/page.tsx` y `planificacion/page.tsx`: usan `SAFETY_NOTE`.
- `ajustes/compat-view.tsx` y `ajustes-view.tsx`: textos sin la MCC como camino principal (el modo simulado y «Avanzado» siguen).
- `docs/ESTADO.md` §6.90: una línea.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
Se dejó tal cual la pantalla de leads (Data Manager API), que sí usa una cuenta de servicio propia por diseño.

## Qué verificar manualmente
- Con Ads sin conectar, Hoy y Cartera muestran «Conectar con Google» y el botón abre Ajustes → Conexión.
- Hoy, hallazgo y planificación muestran la misma frase de seguridad.

## Pendientes detectados
Ninguno. Mapa Visual: sin cambios (solo textos); la comprobación se ejecuta con las pruebas.
