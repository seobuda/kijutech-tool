# Google Ads: tanda 6 y lote final, listo para conectar la primera cuenta real
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda6 (desde main fbeb28e0)  
**Commit:** b42be013

## Qué se construyó
Esta sesión fue de coordinación. Enric pidió: «termina lo necesario para conectar una cuenta real y que Eury empiece a
probar la herramienta, así nos dará feedback, pero debe ser funcional». Cada lote tiene su documento de sesión:
`2026-11-29-20-ads-t6-subasta.md`, `-20-ads-t6-previa.md`, `-20-ads-t6-terminos-leads.md`, `-21-ads-final-cuenta.md` y
`-21-ads-final-avisos.md`.

- **Tanda 6 en tres lotes paralelos:**
  - subasta y G7 por regla;
  - vista previa, día 0 y 6B;
  - Términos, Leads, auditoría y carga.
- **Arreglo de integración, 0800bcfd.** La vista previa pasa a trabajar por regla. El lote de subasta movió los umbrales de G7
  de tipo a regla, y casi todas las reglas desaparecían de la pantalla.
- **Revisor de la tanda 6:** dos puntos medios, «pegadas a mano» y el reinicio de G7 por tipo, que fueron al lote final.
- **`docs/ads/VEREDICTO-FABLE-FINAL.md`:** la tanda 6 queda aprobada sin bloqueantes de código.
  - Las purgas son un `DELETE` semanal, línea roja sin OK de Enric, así que se apagan.
  - Recomienda un lote corto antes de conectar (a1-a4) y las condiciones E1-E9 antes de encender los avisos.
- **Lote final.** Los dos primeros agentes se detuvieron a mitad y no se podían reanudar. Con el OK de Enric se lanzaron otros:
  - **A, conectar:** purgas apagadas, a1-a4, día 0 ampliado, «pegadas a mano» sin verificar y con «Quitar la marca», y marcas
    de leads. El revisor lo aprobó sin hallazgos graves ni importantes.
  - **B, encender avisos:** solo sale lo nuevo, «Nada» calla un estadístico, E1-E5 y E9, la vista previa como puerta del
    interruptor y G7 reiniciado por regla. El revisor lo aprobó con cambios, sin nada grave.
- **Integración del lote final:** conflicto en `tests/seguridad.test.ts`, resuelto uniendo las dos entradas.
- **E8 (b42be013):** `manualQuota` en `register.ts`. «Descargar ahora» gasta de la clase diaria y no de la reserva de vigilancia.
- **ESTADO y mapa:** `docs/ESTADO.md` §6.88, cabecera, §16 y §18. El Mapa Visual lo actualizó cada lote y la comprobación del
  mapa pasa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Purgas R11 apagadas por defecto** (`purgeEnabled`, solo admin). Fable y el revisor no coincidían; ante la duda, `CLAUDE.md`
  trata un `DELETE` recurrente como línea roja.
- **«Nada» = silencio para los estadísticos.** Antes caía al dueño. Los hechos, el lanzamiento y el técnico no se pueden callar.
  Se pasó por una auditoría con Opus en esfuerzo alto dentro del lote B.
- **Al encender, lo urgente de las últimas 24 h sale con normalidad.** Lo demás acumulado en sombra queda en Hoy.
- **Se mantiene la decisión de producto de G7:** el veredicto sigue siendo por tipo, pero la propuesta y el reinicio son por regla.

## Qué verificar manualmente
- Ajustes → «Día de la cuenta real»: los pasos con su estado y lo que es de Enric arriba.
- Ajustes → «Vista previa de los avisos»: «qué te habría llegado» por persona y «qué habrías perdido» por regla.
- El interruptor de los avisos: antes de encender sale el resumen y pide confirmar. No encenderlo aún.
- Ajustes → purgas: deben aparecer apagadas y «pendientes del OK de Enric».
- Términos: «Marcar como pegadas a mano» y «Quitar la marca».
- La página de leads de un cliente con la calidad activada debe cargar (el fallo arreglado).

## Pendientes detectados
- **Lo que solo puede hacer Enric:**
  - credenciales y nivel Basic;
  - `BASE_URL`;
  - las fichas de los clientes y la de Eury;
  - decidir E2 (cola del núcleo) y E3 (guardia);
  - el OK a las purgas y la copia externa.

  La lista completa está en `docs/ESTADO.md` §16.
- **Antes de encender los avisos en producción:** revisar `ads_alert_routes`.
- **Falta del plan (no bloquea):** la tabla completa «¿Se puede encender?» de la vista previa y las fases D3 del día 0.
- **Lo que solo confirma la cuenta real:**
  - la sonda;
  - el cupo;
  - los campos de la API v26;
  - el enlace profundo G4;
  - si hace falta token o basta el proyecto.
