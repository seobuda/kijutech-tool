# Google Ads: tanda 4 «Hoy en treinta segundos», con Fable 5.2 de consultor
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda4 (desde 42a62cf2, con la tanda 3 cerrada traída en 20b57738)  
**Commit:** 20211680

## Qué se construyó
Sesión de coordinación. Cada lote tiene su documento: `2026-11-29-16-ads-t4-hoy-cartera.md`, `-16-ads-t4-ficha.md` y
`-17-ads-t4-fable-bloqueantes.md`.

- **4A y 4B en paralelo,** adelantados mientras se revisaba la tanda 3, porque solo tocan pantallas.
- **Integración `feature/ads-fable-tanda4`:** solo chocó el documento de diseño.
- **`lib/operaciones/sim/pantallas-rules.ts`** (49506f29 y 9fdb03ad): con `loading.tsx` (4B), la redirección por permiso llegaba
  con 200 y las pruebas de roles del despliegue la contaban como «ok». Ahora cumple tres cosas:
  - `streamedNavigation` reconoce la marca `NEXT_REDIRECT` / `NEXT_HTTP_ERROR_FALLBACK` dentro del HTML;
  - lo roto se mira antes;
  - 401 y 403 cuentan como «sin acceso».

  Lleva sus pruebas.
- **Revisor de código:** aprobar con cambios. Su punto medio (lo roto quedaba tapado por la redirección) está arreglado en
  9fdb03ad.
- **`docs/ads/REVISION-FABLE-TANDA4.md`:**
  - El veredicto es: desplegar tras B1-B3.
  - Los arreglos se hicieron en 989b4984: la cabecera de Hoy con «Solo lo mío», el verde honesto, los textos de la tarjeta
    («Crear tarea…»), «Otra respuesta», las migas, la frescura de la ficha y «Abrir Google Ads» en la ficha.
- **Se trae la tanda 3 cerrada (lote 3.5)** a esta rama (20b57738).
- **Intermitente de `ads-terminos`:** tenía una causa concreta. Las pruebas encendían la descarga durante `runFullSync`, y el
  planificador de la app local (imagen anterior, misma base) recogía los trabajos de la cuenta de prueba. Cuatro pruebas
  descargan ahora con la descarga apagada, como ya hacía `ads-diagnostico` (20211680).
- **`docs/ESTADO.md`:** §6.86, cabecera, §16 y §18. Mapa Visual actualizado por los lotes; `check-architecture-map` pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **G4 sin verificar:** `links.ts` lleva a la pantalla general y no se inventan parámetros. Se quitaron `__e` y `campaignId`, que
  la pantalla Hallazgo usaba sin verificar; el día de la cuenta real se prueban primero.
- **Lo técnico de Hoy, solo para administración.** Quien no lo es ve una línea con el aviso.
- **«Solo lo mío»:** oculta las tareas por aprobar, que son de todos.
- **Con reglas sin comprobar,** la cabecera sigue en verde con el texto honesto, porque `lead_no_llega` es «no comprobado» en
  toda cuenta sin CRM y en ámbar no saldría nunca.
- **Pruebas que necesitan la descarga encendida** (`ads-hallazgos`, `ads.test`, `ads-cupo`, `ads-compat`): se dejan como están.

## Qué verificar manualmente
- Google Ads → Hoy:
  - la cabecera con urgentes y con «Solo lo mío»;
  - las pestañas;
  - la tarjeta con tres botones y «Otra respuesta».
- Cartera: buscar por número con guiones y los filtros.
- Ficha de una cuenta:
  - el índice;
  - los hallazgos arriba;
  - «Marcar revisada» con la casilla;
  - «Abrir Google Ads» en la cabecera, que no aparece en las simuladas.
- Una pantalla sin permiso para un lector (Ajustes): las pruebas de roles del despliegue deben decir «sin acceso».

## Pendientes detectados
- **El día de la cuenta real:** G4 (lista en `lib/ads/links.ts`).
- **Tanda 5C:**
  - glosario único y textos de U10;
  - «Fuentes de datos propias» (T6) y la etiqueta «Encargar» del historial (`RESPONSE_LABEL`).
- **Tanda 5:** G7 primero.
- **Pruebas:** una base de pruebas aislada de la app local acabaría con los intermitentes que quedan.
