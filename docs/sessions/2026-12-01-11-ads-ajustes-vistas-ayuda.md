# Ads: Ajustes en vistas, ayuda «(?)», descubrimiento OAuth que dice el motivo y despliegue del piloto
**Fecha:** 2026-12-01
**Rama:** feature/ads-arquitecto-producto (une fix/ads-descubrimiento-motivo)
**Commit:** 6d4b43a2

## Qué se construyó
- `lib/ads/oauth-discovery.ts`:
  - si Google deja ver las cuentas del correo pero no leer ninguna, se para y dice por qué (mensaje literal de Google), sin guardar números sueltos;
  - `failedReason` cuando falla solo alguna cuenta.
- `lib/ads/client.ts`: el mensaje de `DEVELOPER_TOKEN_*` habla del nivel de acceso a la API (prueba, Explorer, Basic).
- `lib/ads/oauth-actions.ts`, `lib/ads/access.ts` y `conexion-view.tsx`: muestran el motivo.
- `conexion-view.tsx`: el buscador de «Elegir cuentas» ya no se rellena con el correo (autocompletado de Chrome), y el secreto lleva `new-password`.
- `docs/ads/ACCESO-API-GOOGLE-ADS.md`: el nivel Explorer que aprobó Google el 1 dic (2.880 operaciones al día en cuentas reales) y cómo se vigila el cupo.
- `lib/ads/dia-cero-rules.ts`: el cupo de Explorer pasa de «supuesto» a «confirmado».
- `app/(dashboard)/dashboard/ads/info-tip.tsx`: ayuda «(?)» (`InfoTip`, `WithTip`). Se abre con ratón, toque y teclado.
- `app/(dashboard)/dashboard/ads/ads-section.tsx`: `Section` y `PageHeader` propios de Ads, con la explicación en el «(?)». Unos 30 archivos del módulo los usan.
- `app/(dashboard)/dashboard/ads/ajustes/page.tsx`, `ajustes-view.tsx` (prop `part`) y `lib/ads/vistas.ts` (`AJUSTES_VISTAS`, `ajustesHref`): Ajustes en cinco vistas.
- Enlaces a anclas de Ajustes con su vista: `dia-cero-rules.ts`, `pause-proposals.ts`, `page.tsx`, `avisos-tareas-view.tsx` y `previa-view.tsx`.
- Columnas de «Cuentas que se siguen» con su ayuda, entre ellas qué es el cliente y qué significa el nivel A/B/C.
- `tests/ads-oauth.test.ts`: descubrimiento sin ninguna cuenta legible y con una fallida.
- `docs/ESTADO.md` §6.93.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **No tocar `Section` ni `PageHeader` de `components/ui/page.tsx`**, porque se comparten con todo el panel. Ads usa versiones propias con las mismas props, así que el cambio queda dentro del módulo.
- **Toda `description` pasa al «(?)».** Para un dato corto que debe verse está `summary`; en Casos de oro, las cifras siguen visibles con él.
- **El «(?)» es un popover de Radix que se abre también al pulsar,** no un tooltip que solo sale con el ratón (U26: sin ratón, una ayuda que solo se abre al pasar por encima no se puede ver).
- **Ajustes en cinco vistas** según la regla «una vista, una pregunta». Los botones «Avisos y tareas» y «Vista previa» pasan a la vista de avisos. Se quita «Volver a Google Ads», que duplicaba las migas.
- **Despliegue entre las 09:15 y las 12:15,** a petición expresa de Enric («súbelo ya»). Esa ventana protegía las primeras ejecuciones del día de cuentas reales, y aún no hay ninguna seguida. Riesgo bajo.
- **El piloto (tandas de la noche) se despliega sin que Enric lo haya visto antes en la rama,** también a petición expresa suya: lo verá ya en producción y se puede deshacer con `rollback.sh`.

## Qué verificar manualmente
- Ajustes: las cinco pestañas cargan, y la pregunta de cada vista sale debajo de las pestañas.
- El «(?)» junto a cada título abre la explicación con el ratón y al pulsar, y se cierra con Esc.
- Cuentas que se siguen: el «(?)» de Cliente y de Nivel.
- Conexión → «Buscar cuentas»:
  - con Explorer aprobado, salen los nombres y las cuentas de las dos MCC;
  - el buscador no se rellena con el correo al volver a la ventana.
- Hoy (cuatro vistas) y la ficha de cuenta (cabecera fija, Estado y Revisión): N1-N15 del documento del piloto.

## Pendientes detectados
- Validar en el navegador (la extensión de Chrome sigue desconectada).
- Tanda 2 del arquitecto: Términos, Planificación y Mes. Revisar también Avisos y reglas, que sigue con tres bloques largos.
- Pedir el nivel Basic antes de seguir muchas cuentas.
- La prueba mensual de restauración de la copia de seguridad falló el 1 dic a las 04:00; hay que mirar `restore-test.log` en el servidor.

## Revisión de código
El revisor de código dio «APROBAR CON CAMBIOS», sin hallazgos graves. Arreglado antes de fusionar:
- **M1: enlaces de la lista del día de la cuenta real.** Los de «Cupo» van a `?vista=descarga`, la calibración a `?vista=calidad` y las negativas a `?vista=avanzado`.
- **M2: el «(?)» en pantallas táctiles.** El paso del ratón solo abre con ratón. Si ya estaba abierta por el ratón, el clic la fija en vez de cerrarla.
- **M3: estados y avisos que habrían quedado tapados por el «(?)».** Pasan a `summary`, que sigue visible:
  - en el hallazgo: el diagnóstico, el factor y el aviso «En Google Ads»;
  - en Datos: «Día a día»;
  - en Planificación: la revisión;
  - en Hallazgos: el bloque de encendido.
- **m1:** el «(?)» va al lado del título, no dentro del encabezado.
- **m2:** `key={vista}` en `AjustesView`, para que no reaparezcan mensajes de otra vista.
- **m3:** «Avanzado» de la conexión pasa a «Opciones avanzadas de la conexión», para no confundirlo con la nueva vista «Avanzado».
- **m4 (aceptado):** si el correo ve una sola cuenta y esa falla, «Buscar cuentas» da error con el mensaje de Google.
