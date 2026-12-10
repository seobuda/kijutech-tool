# Deuda técnica del bloque F: zona horaria de Ads, carga de Hoy, prueba de restauración y §16
**Fecha:** 2026-12-10  
**Rama:** fix/deuda-noche-11dic  
**Commit:** 338618ea

Encargo: bloque F de `docs/PLAN-NOCHE-11DIC.md` (deuda técnica). Rama propia desde `main`, en un worktree aislado. Sin
fusionar, sin desplegar y sin tocar producción. Sin migraciones.

## Qué se construyó
- `lib/ads/cartera-rules.ts`: `accountRanges` (el periodo de cada cuenta con su propio «hoy» en los «últimos N días») y
  `rangeSpan` (lo que tiene que leer la consulta); `accountPeriods`, `dailySeries` y `carteraFigures` aceptan el periodo
  por cuenta. Puro.
- `lib/ads/cartera-periodo.ts`: `carteraPeriod` recibe la zona de cada cuenta (`timeZone` en `CarteraAccountRef`) y `now`,
  calcula los periodos por cuenta y amplía las dos consultas agrupadas a todos ellos.
- `lib/ads/views.ts`: `adsScreenBase` (ajustes, cobertura, cuentas, hallazgos con sus respuestas y pasadas de las reglas,
  leídos una vez y en paralelo) y `hoyScreenData` (bandeja, salud de la cartera y cifras de 7 días con esa base; la salud y
  las cifras siguen aisladas con `.catch`). `todayView` y `portfolioView` aceptan la base y siguen funcionando solas.
  `portfolioView` hace sus 11 lecturas en paralelo. `PortfolioRow` lleva `timeZone`.
- `app/(dashboard)/dashboard/ads/page.tsx`: Hoy usa `hoyScreenData`; el diagnóstico en sombra va en paralelo con las tareas.
- `app/(dashboard)/dashboard/ads/cartera/page.tsx`: pasa la zona de cada cuenta y `now` a `carteraPeriod`.
- `tests/ads-cartera-periodo.test.ts`: 4 pruebas puras de la zona horaria (el fallo de antes, `accountRanges` en 7 días,
  mes, mes pasado, zona por delante y fechas a mano; cifras y comparación con el periodo propio; las cuentas de Madrid no
  cambian) y la prueba de código fuente de Hoy adaptada.
- `tests/ads-hoy-carga.test.ts` (nueva, con base de datos): recuento de consultas antes y después con el mismo `now` y
  resultado idéntico; cuenta de Santo Domingo de madrugada en Madrid con sus 7 días propios y sin días que falten.
- `tests/restore-test-script.test.ts` (nueva): guarda de los tres fallos de diciembre de `scripts/restore-test.sh`.
- `lib/ads/process-map.ts`: el paso «Pantallas» del Mapa Visual lo cuenta.
- `docs/ESTADO.md`: §16 revisada contra el código, §6.106 (renumerada a §6.111 al fusionar), cabecera y cronología.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Zona horaria: periodo propio solo en los «últimos N días».** Alternativas: (a) dejar el «falta 1 día» (honesto pero
  confunde cada mañana); (b) recortar el final de la cuenta a su ayer (compararía 6 días con 7); (c) la misma opción con
  el «hoy» de la cuenta (lo que enseña su ficha con el mismo selector, y lo que ya hacía la fila de la Cartera). Elegida
  la (c) para 7/14/30/90 días. En «este mes» y «mes pasado» el revisor (Fable) vio que el día 1 de madrugada una cuenta
  de América saltaría al mes anterior bajo el mismo rótulo y su total se mezclaría y compararía: ahí mandan las fechas
  comunes y el día en curso sale como tal. Con fechas a mano también mandan las fechas: el usuario pidió esos días, y un día en curso en la zona de la cuenta sale
  como tal. En la serie diaria del total, un día fuera del periodo propio de alguna cuenta del grupo queda sin punto. Decisión pequeña y reversible
  (solo lógica de lectura): sin protocolo completo.
- **Carga de Hoy: compartir lecturas y no caché.** Una caché entre peticiones podría enseñar hallazgos ya respondidos; la
  base compartida vive solo durante la petición y da el mismo resultado (la prueba lo compara entero).
- **Prueba de restauración:** no había nada que arreglar en el script (los tres fallos se arreglaron el 2-3 dic y pasó
  «ok» en producción el 3 dic; la memoria estaba desfasada). Se añadió una guarda en las pruebas y se simuló en local
  (volcado de la base local restaurado en una base desechable dentro de `kijutech_db`, creada y borrada en el momento):
  0 errores, 259 tablas, 1 partición y 103 migraciones en las dos. No se ejecutó el script completo en local porque arranca
  un contenedor con `docker run`, que el arnés pide confirmar.
- **Fecha:** el plan se llama «noche del 11 dic», pero el reloj marca el 10 dic; los documentos usan la fecha real.

## Revisión y pruebas
- **Revisor de código (Fable):** aprobar con cambios; sin hallazgos graves. Arreglados: el medio (meses naturales con
  periodo propio) y dos bajos (serie diaria con caída falsa; la prueba con base no comprobaba las cuentas de Madrid). El
  cuarto (documento de sesión sin versionar) se resuelve con este commit. Señaló sin poder comprobarlo: una cuenta por
  delante de Madrid (Asia) acaba su periodo en el «hoy» de Madrid; si la descarga no marca ese día como completo, saldría
  con «falta 1 día» por la tarde. Hoy no hay cuentas así.
- **Pruebas** (en contenedor, con el worktree montado): `tsc --noEmit` limpio; `ads-cartera-periodo` (34) y
  `restore-test-script` (6); `ads-hoy-carga` y `ads-ux-vistas` (30), con «[hoy] consultas por carga: antes 40, ahora 24»;
  `ads-datos`, `ads-auditoria`, `seguridad` bien; `arquitectura-guardrails` (23) bien con `--testTimeout=300000`;
  `ads-hallazgos`: 2 fallos que también salen en `main` (ver pendientes). Mapa Visual: `node scripts/check-architecture-map.js`
  OK (actualizado el paso «Pantallas» de `lib/ads/process-map.ts`).
- **Batería completa** (sobre `c5b64d35`, antes de los arreglos del revisor, con `--testTimeout=300000`): 146 archivos,
  1.994 bien, 10 mal. Los 10: los 2 de `ads-hallazgos` (también en `main`) y 8 de `tests/http.test.ts`, que necesitan la
  app arrancada en HTTP (`kijutech_app`, que no se arranca por el bot de Telegram). Tras los arreglos se repasaron los
  archivos afectados (arriba).

## Qué verificar manualmente
- Tras desplegar, Google Ads → Hoy y Cartera: mismas tarjetas y cifras que antes con las cuentas de Madrid.
- Si hay alguna cuenta con otra zona horaria en `ads_accounts.time_zone`: de madrugada en Madrid ya no debe salir «falta 1
  día» en «Últimos 7 días» ni en la Cartera con 7/14/30/90 días.
- `bash scripts/run-restore-test.sh` (Enric) para estrenar en el servidor la última versión del script; si no, el cron del
  1 ene a las 04:00. Resultado en `bash scripts/server-status.sh`.

## Pendientes detectados
- `tests/ads-hallazgos.test.ts` falla también en `main` (comprobado el 10 dic a las 08:50 de Madrid, fuera de la ventana de
  00:00-04:00): no aparece el «cambio ajeno» del dueño de Abogados y la prueba siguiente falla en cadena. Sin diagnosticar.
- Las pruebas de `tests/arquitectura-guardrails.test.ts` superan los 30 s con el worktree montado desde Windows (pasan con
  `--testTimeout=300000`); en `deploy.sh` corren dentro del contenedor y no les pasa.
- `CLAUDE.md` dice que el arnés aún pregunta al editar el esquema y las migraciones; desde `5fd153c0` ya no (lo actualiza
  Enric).
- El `|| 'dev'` del HMAC de Google OAuth (`lib/agentes/integrations.ts`) y `uniqueBy` en `lib/operaciones/watch.ts` siguen
  pendientes (el primero es del bloque E de seguridad).
- La medida de Hoy es con 5 cuentas simuladas; con las 25 de `tests/ads-carga.test.ts` no se volvió a medir el tiempo.
