# Modelo operativo: M1 tanda 2 (negativas de Ads) y M2 (arreglos de la IA en la cabina)
**Fecha:** 2026-12-13  
**Rama:** feature/ejecucion-agentes  
**Commit:** e4a01d6

## Qué se construyó
- `lib/ads/approval-source.ts`, `lib/ads/term-store.ts`, `lib/ads/action-card.ts`: fuente de tarjetas `ads.negativas`.
  - Hay una tarjeta por lote abierto, con las negativas seguras (R1, de campaña) pendientes de cuentas reales y seguidas.
  - Cada tarjeta lleva como mucho 12 negativas, las de más gasto, y todas se ven en «Ver por qué».
  - Antes de aprobar hay pregunta de comprobación.
  - Aprobar las marca como aprobadas en el lote, igual que en Términos. No escribe en Google Ads.
- `lib/ads/writes.ts`: tras escribir negativas en una cuenta real, la tarea queda «pendiente de verificar» (fuente `ads.escritura`) con tres comprobaciones.
- `lib/core/capabilities.ts`: familia de piloto nueva «I+D IA» (`ia`).
- `lib/ai/quality/approval-source.ts` + `register.ts`: los arreglos de prompt examinados son tarjetas de I+D IA.
  - Se aplican con `applyFix` tras la pregunta, solo desde el panel y por una persona.
  - Solo los decide el piloto de I+D IA (titular o suplente) o un super_admin; un admin que no es piloto, no (tipo `pilotOnly`). El piloto de I+D IA lo nombra solo un super_admin.
  - La tarjeta enseña las líneas que cambian del prompt.
- `lib/operaciones/cabina-check.ts`: la huella de la tarjeta incluye la evidencia.
- `lib/ai/budget.ts` y `lib/operaciones/automations.ts`: el tope duro de IA del mes pasa a 150 USD por defecto.
- Mapa Visual (`lib/ads/process-map.ts`, `lib/ai/quality/process-map.ts`) y `docs/ESTADO.md` §6.127.
- Pruebas:
  - `tests/ads-negativas-tarjeta.test.ts` y `tests/ia-arreglo-tarjeta.test.ts`, nuevas;
  - `tests/ads-escritura.test.ts`, ajustada;
  - la batería completa da 2.479 bien.

- **Las dos escaleras** (`lib/operaciones/cabina-ladders.ts`, `cabina.ts`, pantallas de Mi cabina y Feedback, `tests/cabina-ladders.test.ts`): ver `docs/ESTADO.md` §6.128.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **La tarjeta de negativas aprueba, no escribe.** La escritura en Google Ads sigue en Términos con su plan y su confirmación. Motivos:
  - las barreras G2 solo dejan crear planes en `write-actions.ts`;
  - las escrituras siguen apagadas;
  - el piloto decide en la tarjeta y confirma la escritura donde ya existía.
- **Máximo 12 negativas por tarjeta,** las de más gasto. Así la persona ve todo lo que aprueba; las siguientes salen en otra tarjeta. Lo pidió el revisor.
- **«Ahora no» y «Ya está hecho» no descartan** (descartar las saca 90 días del lote). Las tarjetas responden con lo que hay que hacer en cada caso.
- **Revisión de Fable (M2), un hallazgo grave arreglado:** con la primera versión, cualquier admin podía aplicar un arreglo de prompt desde la cabina; antes solo podía super_admin. Ahora solo el piloto o un super_admin, y lo prueban `tests/ia-arreglo-tarjeta.test.ts` y `tests/seguridad.test.ts`.
- **Las mejoras de la IA de Eury son tarjetas de una familia nueva «I+D IA».** No es un permiso nuevo en `lib/auth`. Solo aplica arreglos ya examinados (nota antes y después). La edición libre de prompts sigue siendo de super_admin.
- **El tope de IA cambia el valor por defecto.** No se ha tocado el valor guardado en producción: si hay uno, Enric lo cambia en Sistema → Automatizaciones.

- **Escaleras:** solo relajan el trabajo interno. Lo que gasta, publica, envía o borra no se relaja nunca. La escalera B no despliega «Ver por qué» para respetar el recorte de texto. Revisión de Fable: 0 graves; 4 medios y 3 bajos arreglados, con dos desviaciones apuntadas.

## Qué verificar manualmente
- Mi cabina → Pilotos: aparece la familia «I+D IA». Enric (super_admin) nombra a Eury como titular.
- Con negativas R1 pendientes en un lote de una cuenta real, sale su tarjeta en Mi cabina (piloto de Ads) o en Para ti.
- Al pulsar «Aprobar las negativas», sale la pregunta y después quedan aprobadas en Términos.

## Pendientes detectados
- La prueba del camino positivo (cuenta real → pendiente de verificar) necesita una cuenta no simulada con escritura; ahora solo está probado que en las simuladas no se registra nada.
- La tabla `ai_prompts` es global: aplicar un arreglo cambia el prompt para todas las cuentas. Hoy solo hay una cuenta real.
