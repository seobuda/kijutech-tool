# Usabilidad: arreglos del bloque C (veredicto del juez Fable)
**Fecha:** 2026-12-10  
**Rama:** fix/ux-perfiles-11dic (desde feature/agencia-autonoma)  
**Commit:** 809b9503

Lista aplicada: «Aplicar ya» del veredicto del juez en `docs/ux/PRUEBAS-UX-PERFILES-11DIC.md`. Sin migraciones, sin
tocar `lib/auth/`, `app/(login)/`, Docker ni prompts. Sin fusionar ni desplegar.

## Qué se construyó
- `app/globals.css` (H-04): tema claro, `--success: oklch(0.5 0.14 155)`, `--destructive: oklch(0.54 0.21 25)`,
  `--info: oklch(0.52 0.15 250)`. El tema oscuro (`.dark`) no cambia. **`--brand` no se toca** (H-01, decisión de Enric).
- `operaciones/encargos/page.tsx` (H-04, H-08): sin `text-muted-foreground/70`; la fecha límite con `fmtDay`
  (`es-ES`, día y mes corto, en UTC porque se guarda como AAAA-MM-DD), como «Creado» sin la hora.
- `components/app-shell/app-shell.tsx` (H-04, H-19): grupos de la barra lateral sin `/80`; enlace «Saltar al contenido»
  (`sr-only focus:not-sr-only`) como primer hijo de `#app-root` y `<main id="contenido" tabIndex={-1}>`.
- `ads/cartera/cartera-table.tsx` (H-02): `relative overflow-x-auto` en el contenedor con scroll. Sin cabecera fija.
- `ads/finding-card.tsx` (H-05, H-06): `inline-flex min-h-6 items-center` en «Abrir el hallazgo» y «Ver estos datos»;
  `whitespace-normal` en la insignia «No comprobado desde…».
- `ads/hoy-franja.tsx` y `ads/_ui/health-split.tsx` (H-05): `min-h-6` en las bandas de «Por hacer» y en los nombres de
  cuenta de «Salud de la cartera».
- `projects/page.tsx` (H-06): `grid-cols-1` en la rejilla de proyectos.
- `operaciones/clickup-admin-action.tsx` (nuevo, H-03 a): «Ir a Ajustes ClickUp» solo si `isAdmin`; si no, «Pide a un
  administrador que conecte ClickUp.». Lo usan `operaciones/page.tsx`, `nuevo/page.tsx` y `equipo-hoy/page.tsx` con
  `checkPermission('admin')` (solo se usa; `lib/auth/` no cambia) y `sync-pending.tsx` (recibe `isAdmin` de la página;
  sin espacios: «Pide a un administrador que elija los espacios en Ajustes ClickUp.»).
- `lib/core/client-rules.ts` + `clientes/[id]/tab-contactos.tsx` (H-12): `telHref` (quita separadores, conserva `+`) y
  el teléfono de contactos y locales como enlace `tel:`.
- `conocimiento/conocimiento-view.tsx` (H-21): «propónlo» → «proponlo». El prompt de `lib/agentes/store.ts` no se toca.
- `lib/ads/glossary.ts`, `lib/ads/finding-rules.ts`, `lib/ads/findings-store.ts` (H-07): `foreignChangeLine` pura;
  tipo de recurso y operación con `changeLabel` (más tipos del historial), campos con la tabla nueva `CHANGE_FIELD` y
  valores anterior → nuevo (micros a moneda con `lib/ads/format.ts`, ROAS en %, estado en castellano). Un campo fuera de
  la tabla sale como «otro ajuste»/«otros N ajustes»; presupuesto sin cifras: «cambió el presupuesto (Google no da la
  cifra)». `findings-store` pasa `oldValue`.
- `tests/ux-perfiles-11dic.test.ts` (nuevo): 37 pruebas puras y de código (contraste WCAG calculado desde los `oklch`
  de `:root`, clases de maquetación, permisos de ClickUp, `telHref`, salto al contenido, errata, `foreignChangeLine`).

### Contrastes (WCAG, luminancia relativa desde oklch recortado a sRGB)
| Par | Antes | Después |
|---|---|---|
| `--success` sobre `--success-soft` | 3,34 | 4,97 |
| `--success` sobre blanco | 3,70 | 5,51 |
| `--destructive` sobre `--destructive-soft` | 3,81 | 4,91 |
| `--destructive` sobre blanco | 4,38 | 5,65 |
| `--destructive-foreground` sobre `--destructive` | 4,26 | 5,49 |
| `--info` sobre `--info-soft` | 3,50 | 4,89 |
| `--info` sobre blanco | 3,94 | 5,51 |
| `muted-foreground/70` → `muted-foreground` sobre blanco | 2,97 | 5,51 |
| `muted-foreground/80` → `muted-foreground` en la barra lateral | 3,43 (medido por el juez) | 5,28 (juez) |
| blanco sobre `--brand` (sin cambiar, H-01) | 3,10 | 3,10 → con la propuesta del juez `oklch(0.54 0.19 44)` ≈ `#c23800`: 5,46 |

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **`app/globals.css` sin aprobación previa de Enric** pese a `.claude/rules/ads-ui.md` punto 6: lo pidió la lista del
  juez para H-04, solo se oscurecen tres tonos de estado del tema claro y se revierte con un commit. `--brand` sigue igual.
- **`min-h-6` en `HealthAttention` (pieza compartida)**: también se ve en el panel de la Cartera. Se aplica en la pieza para
  no duplicarla; solo añade altura mínima a los nombres (la tabla de Cartera no se toca).
- **Pieza `ClickUpAdminAction`** en vez de repetir el condicional en cuatro sitios; el permiso se decide siempre en el
  servidor. En «sin espacios» el texto pide elegir los espacios (ClickUp ya está conectado).
- **Fecha límite en UTC** para que un AAAA-MM-DD no cambie de día por la zona horaria.
- **Formato de moneda de `lib/ads/format.ts`** en el cambio ajeno («30 €», no «30,00 €»).
- **La tabla de etiquetas vive en `lib/ads/glossary.ts`** (vocabulario único, PA-05), la composición en `finding-rules.ts`.

## Qué verificar manualmente
- Tema claro: insignias verdes, rojas y azules legibles; botones rojos de borrar; gráfico de Salud (rojo). Tema oscuro igual que antes.
- Cartera a 1280 y 328 px: la página no se desplaza en horizontal; «Cuenta» queda fija al desplazar la tabla.
- Ads Hoy en móvil: la insignia «No comprobado desde…» parte línea; los enlaces de la tarjeta y las bandas se pulsan bien.
- Con un usuario editor y sin ClickUp conectado: el Bloc, Nuevo encargo y Equipo hoy dicen «Pide a un administrador…».
- Tabulador al cargar cualquier pantalla: aparece «Saltar al contenido» y lleva al contenido.
- Un hallazgo «Cambio ajeno» reevaluado: líneas en castellano y, en presupuestos, «30 € → 45 €».

## Pendientes detectados
- **H-01 (Enric):** naranja de marca. El juez propone `--brand: oklch(0.54 0.19 44)` (≈ `#c23800`, blanco encima 5,46:1);
  hoy 3,10:1. En tema oscuro, `text-white` sobre `--brand` da 2,64:1: hipótesis del juez, `text-brand-foreground` (7,13:1).
- Quedan 18 usos de `text-muted-foreground/NN` fuera de Encargos y la barra; revisar uno a uno.
- `equipo-hoy/page.tsx`: el enlace «Revisar ajustes» del error de carga también lleva a una pantalla de administración.
- H-03 b) (redirección muda de `requirePagePermission`, `lib/auth/`), H-08 (buscador y filtros), cabecera fija de H-02,
  H-10 y el resto de hipótesis: decisión de Enric o prueba con persona real.
- Las líneas de cambio ajeno ya guardadas en hallazgos vivos se reescriben en la siguiente evaluación.
- `tests/ads-hallazgos.test.ts`: 2 fallos que ya existían en la base (comprobado en `feature/agencia-autonoma`).

## Revisión independiente
- **Revisor de código (Sonnet): APROBAR CON CAMBIOS, sin graves ni medios.** Menores arreglados: `telHref` solo enlaza
  teléfonos limpios (dos números o «ext.» no); la fecha límite lleva el año si es de otro año; `changeLeaf` busca estado,
  nombre y fechas solo en el recurso cambiado; y `docs/PLAN-NOCHE-11DIC.md` restaurado (el primer commit, con `git add -A`,
  arrastró 6 líneas borradas que no eran de esta sesión). Sin arreglar: la revisión visual de los tonos (queda en «Qué verificar»).
- **Auditor de UX (Opus): APROBAR CON CAMBIOS, ninguna gravedad alta.** Arreglado: la línea del cambio ajeno ahora es
  «24 nov · Cambio en presupuesto en «Marca»: …» (sustantivo sin concordancia de género, fecha con `day()` de
  `lib/ads/format.ts`, «estado, ahora en pausa» sin dos signos de dos puntos, tipo desconocido como «otro elemento»), y la
  zona con scroll de la Cartera es una región con nombre y foco (`role="region"`, `tabIndex={0}`).
  Sin arreglar (apuntado):
  - **Media:** la barra horizontal de la Cartera queda bajo la última fila; con ratón cuesta llegar a «Próxima». Opciones:
    aviso «desliza →», altura máxima del contenedor o mover «Próxima» junto a las columnas fijas. Es decisión de diseño
    (el criterio era no poner cabecera fija): para el arquitecto de producto y validar en navegador.
  - **Media (anterior a esta rama):** el historial sigue con identificadores de la API en el guion de Revisión
    (`lib/ads/revision-views.ts:113`), la línea de tiempo (`revision-view.tsx:88`), `softenForOwnChange`
    (`finding-rules.ts`, «la agencia cambió CAMPAIGN (…)») y `diagnosis.ts:804`. Siguiente paso natural: usar
    `foreignChangeLine`/`changeFieldLabel` allí.
  - **Baja:** insignia de varias líneas con `rounded-full` a 328 px; la fila de grupos de la cabecera pasa sobre «Cuenta» al desplazar.

Mapa Visual: sin procesos, tablas, prompts ni automatizaciones nuevas; `node scripts/check-architecture-map.js` pasa.
