# Google Ads · lote final antes de conectar la primera cuenta real (en sombra)
**Fecha:** 2026-11-29  
**Rama:** feature/ads-final-cuenta (sale de `0800bcfd`, la integración de la tanda 6 sin desplegar)  
**Commit:** fde50af5

## Qué se construyó
Fuentes: veredicto final de Fable (§2.1, §5 a1-a4 y b7) y la revisión de código de la tanda 6.

- `lib/ads/register.ts`: las dos purgas semanales (R11) siguen registradas pero cada pasada relee el interruptor
  `ads_settings.state.purgeEnabled`; **apagadas por defecto** (borran filas: línea roja hasta el OK de Enric).
- `lib/ads/dia-cero.ts`: `adsPurgeOn` y `setPurgeEnabled` (guarda quién y cuándo en `purgeChanged`); los hechos nuevos del
  día 0 (cupo sin «fondo», modo de la última prueba, purgas, enlace a Google Ads, reparto y respuestas de Hoy por tipo).
- `lib/ads/dia-cero-rules.ts`:
  - a1: los pasos 6 y 8 cuentan solo vigilancia y diaria; el histórico y la sonda se dicen aparte y ya no dan «Comprobado».
  - a4: el paso 1 vale tanto si el nivel es del proyecto de Google Cloud como del token, y dice qué comprobar en cada caso;
    «Probar conexión» exige que la prueba sea de la credencial de ahora.
  - D3: fases «Días 3 a 7», «Dos semanas en sombra» y «Cuándo se enciende cada cosa» (pasos 18-36), más festivos, hora de
    conexión, purgas y enlace a Google Ads.
  - D4: «18» pasa a «17b»; con la repetición real hecha, «dos cuentas» e «interruptores» no salen en rojo al ampliar.
- `lib/ads/access.ts`: `lastTest` guarda `mode`.
- `lib/ads/previa-actions.ts`: `setAdsPurgeEnabledAction` (admin) y `Object.hasOwn(KIND_INFO, k)` (revisor, BAJO).
- `app/(dashboard)/dashboard/ads/ajustes/dia-cero/*`: las seis fases con su nota, y el interruptor de las purgas con
  confirmación («Sí, Enric ha dado el OK»).
- `lib/ads/audit-rules.ts`, `audit.ts`, `audit-queries.ts`:
  - a2: una negativa exacta frente a una palabra clave de frase o amplia ya no es «mal»;
  - a3: una lista enlazada que llega vacía deja el control «sin comprobar» (o se anota si hay un conflicto real).
- `lib/ads/sim.ts`: Abogados enlaza «Negativas de la MCC», que llega vacía.
- «Pegadas a mano» (revisor, MEDIO):
  - `lib/ads/term-labels.ts` (`isByHand`), `terms.ts` (`unmarkPastedByHand`; `closeByHistory` verifica lo marcado a mano),
    `actions.ts` (`unmarkAdsTermsPastedAction`), `term-views.ts` (`byHand`), `term-batch.tsx` («pegada a mano · sin
    verificar» y «Quitar la marca»);
  - `revision.ts` y `plan.ts` (con `appliedEvent` desde `plan-store.ts`) dejan fuera lo «a mano».
- Lista de leads (revisor, BAJO): `lead-store.ts` (`confirmListMarks` quita la marca con «nuevo»), `lead-list-marks.ts`,
  `lead-views.ts` (`fromList`), `lead-actions.ts` y `client-leads.tsx`.
- `lib/ads/process-map.ts`: el Mapa Visual dice «purga apagada: pendiente del OK de Enric» y recoge lo nuevo del día 0, la
  auditoría y los términos. `node scripts/check-architecture-map.js` pasa.
- Pruebas:
  - `tests/ads-final-cuenta.test.ts` (nueva);
  - `tests/ads-previa.test.ts` y `tests/ads-t6-terminos-leads.test.ts` (ajustadas);
  - `tests/seguridad.test.ts` (las dos acciones nuevas).
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora a1-a4 D3 D4 R11 · Lote final».

- Arreglos del revisor terminados en una segunda sesión (`fde50af5`):
  - `lib/ads/term-store.ts` (`unmarkByHandInBatch`): «Quitar la marca» relee el lote vigente, desmarca y reabre en una sola
    transacción con el candado de la cuenta; el prefijo se compara con `left()` y no con `LIKE` (el «_» de «a_mano:» es
    comodín en `LIKE`);
  - `lib/ads/terms.ts` (`unmarkPastedByHand`) usa esa función;
  - `lib/ads/lead-store.ts` (`confirmListMarks`): volver a «nuevo» es una sola sentencia con `NOT EXISTS` sobre las subidas,
    así que una subida creada entre medias no se pierde.
- Pruebas, en serie en el contenedor: 36 archivos (`tests/ads*`, `seguridad`, `auditoria`, `arquitectura-guardrails`,
  `pantallas*`), 781 pasan y 11 «todo», ninguna falla. `tsc --noEmit` limpio. `node scripts/check-architecture-map.js`
  pasa (22 automatizaciones, 20 tareas, 7 prompts, 43 tablas, 116 pasos en 16 mapas).
- Revisor de código (`revisor-codigo`, sobre `git diff 0800bcfd...HEAD`): **APROBAR**, sin hallazgos graves ni importantes.
  Dos BAJO:
  - «Quitar una marca de lista deja `value` y `service`»: descartado, porque la marca desde una lista nunca los escribe
    (`confirmListMarks` solo pone etapa y motivo);
  - carrera teórica en `closeByHistory` (lee lo marcado a mano sin el candado): sin efecto, porque solo vuelve a marcar
    algo que el historial de Google confirma aplicado. Se deja así.

## Migraciones aplicadas
Ninguna. El interruptor y su autor van en `ads_settings.state` (jsonb); lo «a mano» usa el `applied_event` que ya existía.

## Decisiones técnicas tomadas en auto mode
- **Purgas: interruptor en vez de quitarlas.** Siguen registradas, pero devuelven 0 si `purgeEnabled` no es `true`.
  - El interruptor está en la pantalla del día 0 (paso 9, solo admin), con un texto que pide el OK de Enric.
  - Alternativas descartadas:
    - comentarlas: obliga a otro despliegue cuando Enric diga que sí;
    - quitar el registro: se pierde el código probado.
- **Filas de «cuándo se enciende»: «Comprobado» = se cumple la condición**, no «está encendido».
  - Lo dice la nota de la fase.
  - Encender sin cumplir la condición sale «Revisar».
  - Las filas sin dato que lo pruebe (ceros, parada, diagnóstico, tareas automáticas, negativas, pausa) son manuales.
  - La tabla «¿Se puede encender?» de la vista previa (b6) es del otro desarrollador y no se toca.
- **Límite del paso 18:** el 70 % del cupo Explorer (2.016), porque el nivel no se puede leer. Con Basic hay más margen y lo
  dice el detalle.
- **D4:** pasado el día 0 (repetición real), «interruptores» y «dos cuentas» quedan «Comprobado» con lo encendido en el
  detalle, en lugar de en rojo.
- **«Quitar la marca»** funciona en el lote vigente de la cuenta, abierto o cerrado por la propia marca; si estaba
  cerrado, se reabre. El revisor pedía «mientras siga abierto», pero marcarlo todo cierra el lote al momento y con esa
  regla no se podría deshacer nunca.
- **Lo marcado a mano se verifica solo:** si el historial de cambios lo ve después, pasa a tener el evento de Google y
  entra en el informe y en lo medible.
- **Quitar una marca de la lista de leads:**
  - no se quita si el lead ya tiene una subida a Google, porque allí no se retira; se dice cuántos quedan;
  - tampoco si la marca se puso a mano en el lead.
- **`lastTest.mode`:** se tocó `lib/ads/access.ts`, fuera de la lista del encargo, porque Fable lo incluye en a4. Una
  prueba guardada antes, sin modo, pide repetir la prueba.

## Qué verificar manualmente
- Ajustes → Día de la cuenta real (modo simulado):
  - aparecen las seis fases;
  - el paso 9 dice «Apagadas: pendiente del OK de Enric»;
  - «Encender las purgas…» pide confirmación, y «Apagar las purgas» vuelve atrás.
- En la misma pantalla: tras «Probar conexión», el paso del día 0 sale «Simulado»; los pasos 6 y 8 enseñan el histórico y
  la sonda aparte.
- Lote de términos de una cuenta simulada:
  - aprobar y «Marcar como pegadas a mano…»: salen «pegada a mano · sin verificar»;
  - «Quitar la marca» las devuelve a «por pegar» y el lote se reabre.
- Leads: en una lista enviada, guardar una marca y luego elegir «Sin marcar (quita la marca)». Al guardar, el contacto
  vuelve a «nuevo».
- Auditoría de Abogados (simulado): «negativas que bloquean» sigue en «mal» y anota «Negativas de la MCC».
- `docker logs kijutech_app` sin `ReferenceError` tras el despliegue.

## Pendientes detectados
- **OK de Enric a las purgas.** Hasta entonces, apagadas: no borran nada; solo crecen dos tablas.
- `docs/ESTADO.md` no se toca en esta rama (lo consolida el coordinador).
- De Fable siguen abiertos:
  - b1-b6 y c1-c3: E1-E5, vista previa con «no se sabe», tabla «¿Se puede encender?», A10 al parte. En parte son del otro
    desarrollador;
  - las notas menores: marca por prefijo, negativas de cuenta, base por regla de la vista previa.
- Pasos que se comprobarán con la cuenta real:
  - qué nivel de acceso da Google (token o proyecto);
  - si las listas de la MCC se leen desde la cuenta cliente (N2);
  - el enlace directo a Google Ads.
- `sombra_ia` (coste de IA) es manual: no hay aún un dato del gasto de IA del módulo proyectado a 30 días que leer desde
  aquí.
