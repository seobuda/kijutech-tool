# Una sola columna izquierda y un solo tema en toda la plataforma
**Fecha:** 2026-12-24  
**Rama:** feature/columna-unica  
**Commit:** `7a6df814e325ebc0f6547ce7975ac25159a6d5a9`

Encargo de Enric: Google Ads v2 traía su columna, su tema oscuro y su letra, y parecía otra herramienta. ID: COLUMNA-UNICA. Base: `5f159404`. Propuesta aprobada el 24 dic.

## Qué se construyó
**Columna global** (`components/app-shell/`)
- `nav.ts`: Google Ads es un espacio propio tras Clientes, también para el lector, con nueve secciones (tres solo para administración).
- `nav-list.tsx` (nuevo): la lista abierta, contraída (cada icono abre sus secciones) y en el móvil, con contadores.
- `sidebar-state.ts` (nuevo): recuerda la elección. El botón de abrir y contraer está siempre desde 768 px.
- `app-shell.tsx`: sin nada propio de Google Ads. Borrados `ads-rail.tsx` y `ads-shell.module.css`.

**Google Ads** (`app/(dashboard)/dashboard/ads/`)
- `_navigation/account-bar.tsx`, `account-tabs.tsx`, `data-line.tsx`, `help-dialog.tsx` (nuevos): barra de la cuenta, once pestañas, fecha de los datos y «Preguntar a mi responsable».
- Borrados `sidebar.tsx`, `ads-theme.module.css` y `ads-tabs.tsx`.
- Colores revisados en claro y oscuro en 18 archivos. El informe al cliente es una tarjeta normal.

**Resto de la plataforma**
- `app/globals.css`: anillo de foco, contador rojo y fondo rojo suave, legibles en los dos temas.
- `dashboard/not-found.tsx` y `dashboard/[...resto]/page.tsx` (nuevos): la página «no encontrada» conserva la columna.
- Colores fijos cambiados por los comunes en Aprendizaje de agentes, Mapa del sistema, Cabina, Director y grupos de palabras de SEO.
- Borrados los tres archivos del asistente SEO retirado (aprobado por Enric).

**La regla**: `CLAUDE.md`, `docs/DIRECCION.md`, `.claude/rules/`, las skills de diseño, los tres agentes revisores y los documentos de Ads (AI-13, PA-14, AP-14). La hace cumplir `tests/plataforma-una-columna.test.ts`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Sin elección guardada**, la columna sale abierta desde 1280 px y contraída por debajo. El antiguo valor `open` cuenta como sin elección, porque nadie lo elegía.
- **Contadores**: se piden al entrar en Google Ads, cada 5 minutos y tras una acción. No en cada clic.
- **Cuentas sin seguimiento**: la barra las identifica, pero no salen en el selector.
- **Integraciones** no se enseña en cuentas simuladas: su página ya respondía «no encontrada».
- **Seis excepciones de la prueba**, todas anteriores a esta rama. Las decide Enric:
  1. Agentes → Conversaciones: lista de chats, es contenido.
  2. Google Ads → Qué hacer: lista de tareas, es contenido.
  3. Mapa del sistema: hoja de la librería que dibuja el diagrama.
  4. Entrada (login): panel de marca.
  5. Avatares: un color por persona.
  6. Degradado del logotipo.

  Además, `app/layout.tsx` (color de la barra del navegador en el móvil) queda fuera de la regla de colores, como `app/globals.css`.

## Revisiones
Construye Opus 5.6 (tres agentes en ramas separadas).

| Quién | Commit | Veredicto |
|---|---|---|
| `revisor-codigo` (Sonnet 5.6), vuelta 1 | `84bdfe50` | Aprobar con cambios: tres medios y dos bajos, corregidos |
| `revisor-codigo`, vuelta 2 | `73bd731d` | Aprobar con cambios: huecos de la prueba, cerrados; pide el visto bueno de Enric a las excepciones |
| `auditor-ux` (Fable 5.2), vuelta 1 | `73bd731d` | Aprobar: seis hallazgos bajos, dos corregidos |
| `revisor-codigo`, vuelta 3 | `06b37bfb` | Aprobar, con el visto bueno de Enric a las excepciones |
| `auditor-ux`, vuelta 2 | `06b37bfb` | Aprobar con cambios: una dirección inexistente perdía el tema oscuro. Confirmado en navegador y corregido |

La comprobación final sobre el commit que incluye este documento queda en el registro de Brain (`scripts/brain.py`).

## Comprobado en navegador
Aplicación compilada, aislada y con datos inventados (puerto 3101, sin bot ni cola). Capturas en `docs/google-ads-v2/columna-unica/` (`antes/` y `despues/`), sin subir a Git: las de antes llevan clientes reales.

Sobre `def2ef08`, 27 pantallas en claro y en oscuro (Inicio, Clientes, Equipo, Agentes, Operaciones, Mapa, Conocimiento, no encontrada, 9 de Ads y 10 de cuenta):
- Columna de 256 px abierta y 68 px contraída, con los mismos colores y letra en todas. Botón siempre visible a 1440, 1100 y 800 px; la elección se mantiene al cambiar de sección. Sin salto al cargar.
- Sin desbordamiento a 1440, 1100, 800 ni 375 px. Filas del menú móvil de 44 px.
- Teclado: el icono contraído abre sus secciones, Intro navega y Escape devuelve el foco.
- Cambiar de cuenta conserva el apartado y el periodo. Ocho direcciones antiguas llegan a su pantalla.
- Cero errores de consola, salvo el 404 esperado de la dirección inventada.
- Contraste del texto medido: en Ads, todo a 4,5:1 o más.

El uso (anchos, teclado, móvil, lector) se midió en `70aaadd8`; después solo cambiaron el Mapa, el margen de «no encontrada» y conservar el tema al repintar, comprobado en el commit de arriba.

Sin ver: SEO de un proyecto (los datos inventados no tienen ninguno), estados de carga y error de la barra, y datos reales.

## Qué verificar manualmente
1. Google Ads, Clientes, SEO y Operaciones: la columna no cambia al pasar de una a otra.
2. Contraer y abrir la columna en el portátil, y recargar.
3. Cambiar entre claro y oscuro dentro de una cuenta con datos reales.
4. Con la columna contraída, pulsar el icono de Google Ads.
5. Entrar como lector: ve Google Ads sin las secciones de administración.

## Pendientes detectados
- **Cerrado el mismo día**: publicado en `8a65cbe1`, con siete excepciones aceptadas por Enric. Lo de abajo se corrigió en [los retoques](2026-12-24-20-columna-pendientes-menores.md) y en `fix/anchos-ads-y-pendientes`, salvo el contraste de los agentes apagados, que es a propósito.
- `public/fonts/inter/` (unos 877 KB) ya no se usa. No se ha borrado: decide Enric.
- Las tarjetas de agentes apagados de Equipo se leen con poco contraste (2,5:1), a propósito y desde antes.
- Detalles menores de la auditoría sin hacer: pestañas que se deslizan por debajo de unos 1.300 px, contenedores de 1.240 y 1.400 px mezclados en Ads, fecha de los datos repetida en Mi día y motivo del triángulo solo para lector de pantalla.
- Rótulos de grupo del Mapa del sistema con poco contraste (2,9:1 en claro), de antes.
- Datos reales sin mirar con la versión nueva: se hará tras desplegar, solo leyendo.
