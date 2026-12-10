# Tanda 2 de pantallas: marca, aviso de permisos y Ads en castellano
**Fecha:** 2026-12-10  
**Rama:** feature/tanda2-pantallas (desde `main` d721a7e; sin fusionar ni desplegar)  
**Commit:** 3f50b6d

Recomendaciones del informe `docs/INFORME-NOCHE-11DIC.md` aprobadas por Enric (decisión 3, naranja de marca H-01;
decisión 5, redirección muda H-03 b) y dos restos de Ads: nombres de la API en el historial de cambios y la barra
horizontal de la Cartera.

## Qué se construyó
- `app/globals.css`: `--brand` del tema claro pasa a `oklch(0.54 0.19 44)` (≈ `#c23800`). Regla nueva fuera de `@layer`:
  `.dark .bg-brand.text-white { color: var(--brand-foreground) }` (botones de marca en tema oscuro).
- `app/(dashboard)/dashboard/operaciones/pruebas/pruebas-view.tsx`: la hora del bocadillo naranja con
  `dark:text-brand-foreground/70`.
- `lib/auth/permissions.ts`: `requirePagePermission` redirige a `/dashboard?sin_permiso=<nivel>` (único cambio en `lib/auth/`).
- `app/(dashboard)/dashboard/page.tsx`: Inicio lee `sin_permiso` y pinta el aviso encima de la portada.
- `app/(dashboard)/dashboard/_inicio/sin-permiso.ts` (nuevo, puro): mensaje por nivel con lista cerrada.
- `app/(dashboard)/dashboard/_inicio/aviso-sin-permiso.tsx` (nuevo): aviso `role="status"` que se cierra y quita el
  parámetro de la dirección.
- `lib/auth/security-process-map.ts`: decisión nueva en «Permisos por rol».
- `lib/ads/glossary.ts`: `changeLabel` con el sustantivo delante («Cambio en presupuesto», «Alta de anuncio», «Baja de
  campaña»), `changeFieldsText`, `changeRowText` y `humanizeStoredChange`.
- `lib/ads/revision-views.ts` (guion de Revisión), `lib/ads/views.ts` + `ads/cuentas/[accountId]/revision-view.tsx`
  (línea de tiempo con campos traducidos), `lib/ads/finding-rules.ts` (cambio propio de la «parada» y `foreignChangeLine`
  con el mismo rótulo), `lib/ads/audit-rules.ts` (causa de la auditoría), `lib/ads/diagnosis.ts` (evidencia),
  `lib/ads/plan.ts` («Aplicado:»), `lib/ads/pause-proposals.ts` (aviso de Telegram de cambio por API).
- `ads/cuentas/[accountId]/planificacion/plan-section.tsx` y `ads/cuentas/[accountId]/audit-section.tsx`: los textos
  guardados con el formato antiguo se traducen al pintarlos.
- `ads/cartera/cartera-table.tsx`: el recuadro de la tabla con `max-h-[65dvh] overflow-auto` (barra horizontal visible).
- `docs/ads/PATRONES-UI-ADS.md`: patrón PA-12 (tabla ancha con scroll propio).
- Pruebas: `tests/ux-perfiles-11dic.test.ts` (contrastes de marca en claro y oscuro, regla fuera de capa, Cartera),
  `tests/tanda2-pantallas.test.ts` (nueva), `tests/seguridad.test.ts` (destino exacto de la redirección),
  `tests/ads-idioma.test.ts`, `tests/ads-t3-encender.test.ts`, `tests/ads-resumen-panel.test.ts` (rótulos nuevos).
- `docs/ESTADO.md`: §6.116, cabecera y cronología.

### Contrastes (calculados con la fórmula WCAG desde oklch; sin medir en navegador)
| Par | Antes | Después |
|---|---|---|
| Blanco sobre `--brand` (claro) | 3,10 | 5,46 |
| `--brand-foreground` sobre `--brand` (claro) | 2,99 | 5,28 |
| Blanco sobre `hover:bg-brand/90` (claro) | 2,80 | 4,68 |
| `--brand` sobre `card` / `background` / `muted` | 3,10 / 2,97 / 2,78 | 5,46 / 5,23 / 4,89 |
| `--brand` sobre `brand-soft` / `sidebar` / `bg-brand/10` | 2,70 / 2,88 / 2,78 | 4,77 / 5,08 / 4,70 |
| Texto de botón sobre `--brand` (oscuro) | 2,64 (blanco) | 7,13 (`--brand-foreground`); 5,9 con hover |
| `--brand` (oscuro, sin cambios) sobre fondos oscuros | 5,26-7,34 | igual |

### El cambio en `lib/auth/permissions.ts`
```ts
if (!res.ok) redirect(res.error === 'No autenticado' ? '/sign-in' : `/dashboard?sin_permiso=${permission}`);
```
(antes `'/dashboard'`), más el comentario de la función. Nada de sesión, login, cookies, JWT ni `app/(login)/`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Tema oscuro con una regla CSS en vez de editar ~70 botones.** Alternativas: (a) cambiar `text-white` por
  `text-brand-foreground` en 51 archivos (incluye `components/` compartidos y `app/(login)/login.tsx`, línea roja);
  (b) oscurecer `--brand` en `.dark` (rompería el naranja como texto sobre fondo oscuro, que hoy cumple); (c) una regla
  `.dark .bg-brand.text-white` fuera de capa. Elegida (c): un punto, cubre también el botón de entrar sin tocarlo y los
  botones futuros; la prueba exige que siga fuera de `@layer`.
- **Aviso de permisos en Inicio**: el parámetro solo lleva el nivel y Inicio solo acepta los cuatro conocidos
  (`Object.hasOwn`); el texto lo compone el servidor. Al cerrar se usa `history.replaceState` (sin volver a pedir la
  página al servidor).
- **Rótulo del historial con sustantivo delante** («Cambio en campaña»), a raíz del auditor de UX: el participio
  («campaña · cambiado») no concordaba y había dos estilos en la misma pantalla.
- **Textos ya guardados**: se traducen al pintar (`humanizeStoredChange`), sin tocar la base (borrar o reescribir
  datos sería línea roja).
- **Cartera**: altura máxima con scroll propio, sin cabecera fija y sin mover columnas (mover «Próxima» rompía los
  grupos de la cabecera). 75 % → 65 % de la pantalla tras el auditor (a 768 px de alto, con cabecera y filtros, el pie
  del recuadro quedaba fuera).
- No se tocan `--ring` ni `--chart-1` (siguen en el naranja antiguo; no son texto).

## Revisiones
- **Revisor de código (Sonnet)**: APROBAR, sin graves ni medios. 3 bajos: otros `text-white/NN` dentro de `bg-brand` en
  oscuro (no encontró ninguno), `replaceState` no pasa por el router (hoy nadie usa `useSearchParams` en Inicio), el
  aviso vuelve si se recarga sin cerrarlo (intencionado).
- **Auditor de UX (Opus)**: APROBAR CON CAMBIOS, sin altos. Medios arreglados: concordancia del rótulo del historial,
  textos ya guardados con el formato antiguo, altura del recuadro de la Cartera. Bajos arreglados: fechas ISO en frases
  (ahora «23 nov»), «Aplicado: campaña de x» ambiguo (ahora «Cambio en campaña por x el 8 dic»), «cambio · cambiado» sin
  tipo. Bajos sin arreglar (anteriores a la rama): cuatro copias del mapa de autores con nombres distintos para el
  desconocido; ir pasando los botones a `text-brand-foreground`.

## Pruebas
En Docker sobre el worktree (sin `.env`, con `--no-deps`): `tsc --noEmit` limpio; `node scripts/check-architecture-map.js`
OK (31 automatizaciones, 23 tareas, 8 prompts, 46 tablas, 129 pasos en 17 mapas); vitest con `--testTimeout=900000` sobre
`tests/ux-perfiles-11dic.test.ts`, `tests/tanda2-pantallas.test.ts`, `tests/ads-*.test.ts`, `tests/seguridad.test.ts` y
`tests/auditoria.test.ts`: 56 archivos, 1.104 bien, 13 pendientes (`todo`), 0 mal (la única que falló en la pasada final
era una aserción de texto de la propia prueba nueva; corregida y repetida). Las 2 de `tests/ads-hallazgos.test.ts` que el
informe de la noche daba por rotas en `main` pasan (las arregló d721a7e). No se ha pasado la batería completa ni la
segunda vuelta del auditor de UX sobre los arreglos.

## Qué verificar manualmente
- En `http://127.0.0.1:3000`, el naranja nuevo en toda la herramienta (claro y oscuro): botones, enlaces, pestañas
  activas, barra lateral. Cambia el tono de marca en SEO, Operaciones y el botón de entrar.
- Con un usuario editor, abrir una pantalla de administración (p. ej. `/dashboard/operaciones/ajustes`): debe volver a
  Inicio con el aviso «hace falta nivel administración», que se cierra con la X y no vuelve al recargar.
- Ads → Cartera con 20-25 cuentas a 1366×768 y 1440×900: la barra horizontal se ve sin bajar al final y «Próxima» se
  alcanza; la primera columna sigue fija; la rueda dentro de la tabla mueve primero la tabla.
- Ads → cuenta → Resumen → Revisión: el guion y la «Línea de tiempo de cambios» sin `CAMPAIGN_BUDGET` ni `amount_micros`.

## Pendientes detectados
- Sin validar en navegador (contraste real, Cartera, aviso).
- `--ring` y `--chart-1` siguen en el naranja antiguo: el anillo de foco al 55 % sobre blanco es flojo (no es texto, pero
  1.4.11 pide 3:1); decidir si se alinea.
- Cuatro copias del mapa de autores (`cartera-table.tsx`, `revision-view.tsx`, `review-script.tsx`, `hoy-views.tsx`)
  con nombres distintos para el desconocido: pasarlo al glosario.
- `requirePagePermission` en sí sigue igual para 88 páginas; los enlaces de Telegram a pantallas de admin para no
  administradores no están comprobados.
- El Mapa Visual no cambia salvo Seguridad (no hay procesos ni tablas nuevas); la comprobación pasa.
