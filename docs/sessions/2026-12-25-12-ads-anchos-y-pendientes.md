# Anchos de Google Ads y pendientes menores
**Fecha:** 2026-12-25  
**Rama:** fix/anchos-ads-y-pendientes (base `f79343dc`, en producción)  
**Commit:** `7cded887c1ea5b2f3605192f84fe67e4cfcb2dd6`

Encargo ADS-ANCHOS. Enric: «Termina lo de anchos distintos y documentos. Y cualquier otra cosa pendiente que tengamos». Construye Opus 5.6 con tres agentes en paralelo.

## Qué se construyó
- **Un solo ancho**: `_ui/ancho.ts` y `_ui/pagina.tsx` (nuevos). Las pantallas que usaban el contenedor general (1.400 px) pasan a los 1.240 de la cabecera; Revisión e Integraciones, a columna de lectura pegada a la izquierda. Lo vigila `tests/ads-ux-anchos.test.ts`.
- **Importes de los avisos**: dicen lo que miden, con el mismo rótulo en todas las pantallas (`tareas-v2.ts`, `action-card.ts`, `finding-card.tsx`).
- **Mes, Resumen y ficha de reunión**: sin proyección de gasto con menos de 7 días maduros.
- **Medición rota**: ya no se añade la nota sobre otras acciones, tampoco en el alta.
- **Cuenta sin conversiones**: una respuesta sobre una sola acción, o de antes de la racha, no silencia el aviso de la cuenta (`finding-rules.ts`, `findings.ts`, `findings-store.ts`).
- **Festivos nacionales**: cuentan como domingo para los avisos; lo pendiente sale el siguiente día marcado. El parte de la mañana sale igual.
- **Página caída**: no se cierra si deja de poder comprobarse; las que tienen aviso vivo se vuelven a mirar aunque gasten poco, con tope de 5.
- **Descarga a medias**: Campañas y Rendimiento dicen qué nivel falló.
- **Mi día**: dice cuántas cuentas no tienen datos suficientes de hace un año.
- **Retirado**: `hoy-franja.tsx`, `bandeja-index.tsx` y `_ui/figure-row.tsx`, sin pantalla que los usara.
- **Documentos**: seguimiento y sesiones del 24 dic al día; patrón PA-15 y lección L26.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- 1.240 px y no 1.400: es lo que ya deja un portátil de 1.440 con la columna abierta.
- Festivo como domingo, no como día sin avisos: respeta a quien tenga marcado el domingo.
- Ya estaban resueltos y no se tocan: palabras de tienda, cuota en el texto del objetivo y descarga que muere al encolar.
- Las dos funciones `palabras()` no se unen: devuelven campos distintos.

## Revisión
Primera vuelta sobre `41e81e87`: `revisor-codigo` (Sonnet) y `auditor-ux` (Fable), aprobar con cambios. Corregidos todos los hallazgos de Sonnet y los nueve de Fable. El veredicto final y su SHA quedan en el registro de `brain.py`.

## Qué verificar manualmente
- «Qué hacer», Ajustes y Rendimiento de una cuenta real: el contenido empieza y acaba donde la cabecera.
- Pueden aparecer avisos de cuentas sin conversiones que una respuesta antigua tapaba.

## Pendientes detectados
- Festivos autonómicos y calendario de la agencia: no aplazan avisos. Los nacionales están cargados para 2026 y 2027.
- Un aviso que se resuelve mientras espera (festivo o fin de semana) no se envía; ya era así.
- Cartera y el paso del dinero de Revisión siguen proyectando desde el día 1, con otra regla.
- `hoyScreenData` sigue calculando cifras de 7 días que ninguna pantalla pinta.
- Factor de temporada, base de 26 semanas y deriva anual: función nueva, sin decidir.
- De Enric: responsable en 8 cuentas, cliente de dos, conversión principal de Alicante y saldo de DataForSEO. De Eury: validar Ads.

Mapa Visual actualizado; la comprobación pasa.
