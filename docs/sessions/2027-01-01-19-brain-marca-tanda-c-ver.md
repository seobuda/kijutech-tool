# Marca entera: Brain ve cómo queda la página
**Fecha:** 2027-01-01  
**Rama:** feature/marca-c-ver  
**Commit:** ver el registro de Brain (rama desde b40b576a)

Encargo: BRAIN-MARCA, tanda C. Construye Opus 5.6.

## Qué se construyó
- `lib/web/runs/ver.ts` y `ver-rules.ts`: piden la captura, la guardan, comparan el antes y el después y borran lo viejo.
- `lib/agentes/integrations.ts` (`pageSpeedVer`, `leerVista`) y `SpeedSource.ver` en `lib/core/capabilities.ts`: la página en un móvil, entera.
- `lib/web/runs/motor.ts`: espera al antes, mira la primera página antes de tocar la segunda y no deja dar por bueno a medias.
- `app/(dashboard)/dashboard/webs/trabajos/[id]/`: «Ver antes y después» y los avisos en cada tarjeta.
- `app/api/web/captura/[id]/route.ts`: la imagen, con permiso de ver y de la cuenta del usuario.
- 17 habilidades marcadas con `aspecto`.
- `scripts/backup.sh` y `deploy.sh`: la tabla de imágenes no entra en las copias.
- `tests/web-ver.test.ts`.

## Migraciones aplicadas
`0130_capturas.sql`, aditiva: crea la tabla `web_run_shots` con dos índices. El SQL completo está en `lib/db/migrations/0130_capturas.sql`. En local se aplicó tras la copia `backup_pre_capturas_20270101.sql`.

## Decisiones tomadas
La decisión, las alternativas y la auditoría con Fable 5.2 están en `docs/web/habilidades/PLAN-TANDA-C-VER.md`. Además:
- El aviso inmediato es el trabajo parado, que sale en «Brain te espera». No se manda nada por Telegram.
- Los textos nuevos que no se leen avisan aunque no sean los que puso Brain: un fondo cambiado puede tapar otros.
- Las imágenes sin tamaño no avisan aparte: ya se notan en los saltos.

## Qué verificar manualmente
En decoranwo.com, encargar una sección y mirar las dos capturas al terminar.

## Pendientes detectados
- Sin verificar: la respuesta real de Google. En local no hay clave y su cupo sin clave estaba agotado. Se mide en producción antes de darlo por probado.
- Enlace temporal para ver los borradores antes de publicarlos (tanda E).
- Vista de escritorio.
