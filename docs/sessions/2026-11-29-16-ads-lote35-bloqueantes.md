# Google Ads · lote 3.5: bloqueantes de la revisión experta antes de conectar
**Fecha:** 2026-11-29
**Rama:** feature/ads-fable-tanda3
**Commit:** 1edc47aa

## Qué se construyó
Lo que `docs/ads/REVISION-FABLE-TANDA3.md` marca como bloqueante para conectar la primera cuenta real en sombra (B1-B4) y lo
que pedía «si cabe»: E7, E6, P1-4 y P1-1. El detalle está en `docs/ads/DISENO-TECNICO-ADS.md`, apartado «Tanda 3.5».

- `lib/ads/replay.ts`:
  - **B1:** un hallazgo vivo que pasa del parte a interrupción suma su interrupción sin contar otro episodio.
  - **E7:** «ruidosa» desde 0,34 interrupciones por regla, cuenta y mes; «sin datos» por debajo de 60 días-cuenta. Se
    añade la cota de Poisson al 95 % y el veredicto nuevo `poca_prueba`.
- `app/(dashboard)/dashboard/ads/ajustes/calibracion-view.tsx`: etiqueta «Sin ruido, poca prueba».
- `lib/ads/avisos-rules.ts`:
  - **B2:** `isCredentialError` con los códigos reales; nuevas `isKeyError`, `credentialScope` e `isHalfBlind`.
  - **B3:** `statusLine` da el cupo de ayer y las de vigilancia aplazadas; nuevo `STATUS_LINE_FAILED`; `parteChannels`
    manda por Telegram el parte del dueño puesto en «Nada».
  - **P1-4:** nueva `shadowCountsLine`.
- `lib/ads/health.ts`:
  - **B2:** Salud con «todas ciegas» y el alcance del error; una cuenta desvinculada es «aviso» con su nombre;
    `rediscoverOnCredentialError` con la misma condición.
  - **B3:** «comprobada» exige ayer completo; el cupo es el del día del Pacífico anterior.
- `lib/ads/alerts.ts`: el parte dice si la línea de estado falló (B3) y lleva la cifra de las últimas 24 h en sombra
  (P1-4).
- `lib/ads/findings.ts` (`evaluateSourceHealth`) y `lib/ads/register.ts` (**B4**): la regla 15 de cada cuenta, cada hora
  desde el planificador.
- `lib/ads/finding-rules.ts`:
  - **B4:** `SourceHealthInput`.
  - **E6:** nuevas `isBatchUpload` y `actionLagDays`; tope de «sospecha» para las subidas en `ruleMeasurementBroken`.
- **P1-1**, la segunda cuenta de la sonda:
  - `lib/ads/compat.ts`: `pickProbeAccounts`, `runProbeNow` y `queueProbeNow`.
  - `lib/ads/actions.ts`: `runAdsCompatProbeAction`.
  - `app/(dashboard)/dashboard/ads/ajustes/compat-view.tsx`: el segundo selector.
- `lib/ads/process-map.ts`: Mapa Visual actualizado (reglas, avisos, sonda, calibración y medición). La comprobación
  `node scripts/check-architecture-map.js` pasa.
- Pruebas:
  - Nueva: `tests/ads-lote35.test.ts` (8).
  - Ampliadas: `tests/ads-calibracion.test.ts` (B1, E7 y E6), `tests/ads-avisos-llegan.test.ts` (B2, B3 y P1-4) y
    `tests/ads-compat.test.ts` (P1-1).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
1. **B2, alcance «global» también para los errores de la clave o del token**, aunque solo los tenga una cuenta:
   `UNAUTHENTICATED`, `oauth.*`, `DEVELOPER_TOKEN_*`, `invalid_grant`, `http.401` y `authenticationError.*`, salvo
   `CUSTOMER_NOT_FOUND`. Fable solo pedía la MCC o la mitad de las cuentas. Pero un token revocado se ve primero en la
   cuenta que descarga antes y afecta a todas, así que esperar a la mitad retrasaría el «crítico». El permiso denegado
   (`authorizationError.*`, `PERMISSION_DENIED`) sí sigue la regla de la mitad (mínimo 2).
2. **E7, cota de Poisson exacta en vez de `3 / meses` siempre.** Con 0 saltos es la regla del 3 que pedía Fable; con k
   saltos usa el límite al 95 % de k (tabla hasta 10). Con 1 salto, `3 / meses` daría una cota más baja que la real.
   Veredicto nuevo `poca_prueba` («Sin ruido, poca prueba», en ámbar) en vez de reescribir solo el texto de «lista».
   Consecuencia: con 2 cuentas y 90 días ninguna regla puede salir «lista» (hacen falta unos 265 días-cuenta).
3. **E6, la base del hueco excluye los últimos 10 días** (el tope del retraso), para que la propia cola sin subir no lo
   infle. Con alguna subida entre las acciones principales, la prueba de la cuenta entera también se queda en
   «sospecha».
4. **P1-4: «las últimas 24 h»** en vez de «ayer» del calendario. Así no depende de la zona y cuenta los episodios
   empezados en ese tiempo, también los ya cerrados. Se usa el canal actual: lo que escaló cuenta como interrupción.
5. **B3, el dueño en «Nada»:** el cambio va en `parteChannels` (solo lo usa el parte). Sigue apareciendo «Nada» en
   Ajustes, pero el parte del dueño sale por Telegram.
6. **P1-1:** fijar la segunda cuenta exige elegir también la primera, porque si no la herramienta podría escoger como
   primera la misma.

## Qué verificar manualmente
- Ajustes → Compatibilidad: aparece el segundo selector («La elige la herramienta» o una cuenta distinta de la primera),
  y «Pasar la sonda» con dos cuentas elegidas deja en la tabla «cuenta X» y su segunda.
- Ajustes → Calibración, tras «Repetir 90 días» en modo simulado: las reglas sin ruido salen «Sin ruido, poca prueba» con
  la frase «como mucho N interrupciones por cuenta y mes».
- Parte del dueño (modo sombra) en Telegram: «cupo de ayer al N %» y «En las últimas 24 h: …».
- Salud del sistema con una sola cuenta real con permiso denegado: estado «aviso» y su nombre, no «afecta a todas».

## Pendientes detectados
- `ads-terminos` falla a veces, también sobre a0a686de sin estos cambios. Base: 1 fallo de 7. Con los cambios: 4 de 11,
  todos al principio, mientras otros usaban la base. El simulador no tiene acciones de subida y esa prueba no evalúa
  reglas. La última batería completa pasa entera (24 archivos, 552 pruebas). Es intermitente por la base compartida, como
  dice el brief.
- E6 estima el ritmo de subida con el hueco de la base. Con conversiones diarias y subida semanal el hueco es 1 (se usa
  2), y lo que evita la alarma falsa es el tope de «sospecha». Para medir el retraso real hay que guardar cuándo aparece
  cada día (como E9).
- Siguen sin hacer, a propósito: E1-E5, E8, E9 (antes de encender avisos) y R4/R9 (núcleo, pendiente de Enric).
