# Equipo con lo aprendido en Google Ads: Paid Media, usuario de la herramienta y actividad
**Fecha:** 2026-12-12  
**Rama:** feature/equipo-ux  
**Commit:** b751474

## Qué se construyó
Pedido de Enric (12 dic): apuntar todo lo aprendido en Ads para aplicarlo al resto; departamento para Eury; poder enlazar su
usuario; arreglar la portada de Equipo (todo en vertical, «Actividad» vacía).

- `docs/diseno/APLICAR-AL-RESTO.md` (nuevo): 12 lecciones de Ads y lo pendiente en el resto (cabeceras de tabla en
  mayúsculas de `globals.css`, medir cada sección…). Regla en `.claude/rules/ads-ui.md` (punto 9) y en `CLAUDE.md`.
- `lib/agentes/store.ts`: departamento `paid`, «Paid Media (Google Ads)».
- `lib/equipo/web-users.ts` (nuevo): sugerencia del usuario por primer nombre (palabra completa) y clic directo solo con
  una coincidencia.
- `components/equipo/web-user-select.tsx` (nuevo): «Usuario de la herramienta», controlado, vuelve atrás si falla; sin
  usuarios, dice dónde crearlo.
- `app/(dashboard)/dashboard/equipo/[tipo]/[id]/page.tsx`: el selector en la ficha (solo admin), ventana de 24 h, sin
  «Humano» ni departamento repetido.
- `app/(dashboard)/dashboard/equipo/page.tsx`, `member-card.tsx`, `activity-feed.tsx`, `components/equipo/member-avatar.tsx`:
  rejilla, filas, actividad de 24 h con su desplazamiento, «ayer» en la hora, icono para lo automático.
- `lib/equipo/team.ts`: `getActivityToday({ hours })`, `aiWorkItems` (IA de los módulos por función) y `adsWatchItem`
  (hallazgos de la vigilancia de Ads).
- `app/(dashboard)/dashboard/ads/ajustes/avisos/avisos-tareas-view.tsx`: «sin usuario» + «Enlazar» a la ficha.
- `app/(dashboard)/dashboard/operaciones/equipo/equipo-view.tsx`: «Mi panel» → «Usuario de la herramienta».
- `lib/operaciones/profile-actions.ts`: enlazar un usuario refresca todo el panel.
- Pruebas: `tests/equipo-ux-12dic.test.ts` (nuevo), `tests/organigrama.test.ts`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Nombre del departamento** «Paid Media (Google Ads)», clave `paid`: deja sitio a otras plataformas de pago. Se cambia
  en Agentes → Departamentos si Enric prefiere otro.
- **Por qué Eury salía «sin usuario»:** la ficha (de ClickUp) y el usuario de la herramienta se enlazan a mano; la opción
  solo estaba en Operaciones → Fichas con el rótulo «Mi panel». No depende de que Eury inicie sesión.
- **Actividad:** con los agentes autónomos apagados, la fuente real de trabajo automático es `ai_jobs` y la vigilancia de
  Ads; se agrupan (una línea por función) para no inundar. Ventana de 24 h porque a primera hora «hoy» está vacío.
- **No se asigna a Eury ni se enlaza su usuario en producción:** son datos reales; lo hace Enric en dos clics.
- Revisor de código y auditoría de UX (Fable): aprobados con cambios; aplicados (df61ba6, b751474).

## Qué verificar manualmente
- Equipo: departamentos en dos columnas; cada fila con nombre, en qué está o su cargo, y estado; «Últimas 24 horas» con
  líneas de la IA de los módulos y de la vigilancia de Google Ads.
- Ficha de Eury: elegir «Paid Media (Google Ads)» y pulsar «Enlazar con …» (o elegir su usuario en el desplegable).
- Ajustes de Ads → Avisos: Eury ya no sale «sin usuario» (si le falta Telegram, sigue saliendo eso).

## Pendientes detectados
- La vigilancia de Ads solo deja línea si abre hallazgos; falta «revisó N cuentas sin hallazgos nuevos».
- Las líneas de actividad no enlazan a nada (Google Ads → Hoy, Gasto de IA).
- Índice `(tenant_id, episode_started_at)` en `ads_findings` cuando la tabla crezca (migración aditiva).
- Por debajo de 1280 px la actividad queda debajo del organigrama: ver a 1024 px.
- Mapa Visual: sin procesos nuevos; la comprobación pasó.
