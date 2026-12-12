# Redacción de interfaz: reglas de base

Referencia de la skill `contenido-interfaz` (antes en `arquitecto-producto`; las reglas de cantidad y de niveles están en
el `SKILL.md`, que manda sobre esto). La fuente de verdad del vocabulario de Ads es `lib/ads/glossary.ts`, vigilado
por `tests/ads-idioma.test.ts`. Esto no crea un segundo glosario: da criterio para los textos que no están centralizados.

## 1. Reglas

- **Nombra lo que la persona gestiona, no la pieza técnica.** «Avisos de esta cuenta», no «configuración de reglas»;
  «Crear tarea…», no la clave interna del motor.
- **Verbos concretos en los botones**: «Guardar cambios», «Pactar esta versión», «Abrir Google Ads»; nunca «Enviar»,
  «Aceptar» u «OK» si se puede decir qué pasa.
- **La acción conserva su nombre en todo el flujo**: si el botón dice «Marcar revisada», el mensaje dice «Revisada».
- **Errores sin disculpas y con salida**: qué ha pasado y qué hacer. Al usuario, mensaje genérico (`publicError()`); el
  detalle va a los registros.
- **El vacío invita a actuar**: qué falta y el botón que lo resuelve.
- **Mayúscula solo al principio** de títulos, pestañas y botones.
- **Español de la gestora**, sin identificadores internos de reglas o de catálogo, sin claves en crudo (`p.health`, `resourceType`), sin
  anglicismos que el glosario ya tradujo.

## 2. Reglas propias de Ads

- **Honestidad**: «en riesgo», no «perdido»; «no comprobado», no «bien»; «estimación» cuando lo es; «sin datos
  suficientes» en vez de un porcentaje sobre muy pocos datos.
- **Una sola frase de seguridad** sobre lo que la herramienta cambia en Google Ads, en el glosario y usada igual en todas
  las pantallas (P13). Nada de «no cambia nada en Google Ads» donde existe «Aplicar en Google Ads».
- **Un nombre por cosa**: no «expediente», «ficha» y «Resumen» para la misma pantalla (P14); no dos «Calibración» ni dos
  «Vista previa» que hacen cosas distintas (P3).
- **Fechas y cifras** con `lib/ads/format.ts`; de cuándo son los datos, con la misma fuente (`dataFreshness`) y formato en
  todas las pantallas.
- **Fuera el párrafo descriptivo de cada pantalla**; se queda el texto de trabajo (la receta, cómo se comprueba).

## 3. Comprobación rápida de un texto

1. ¿Hace falta para decidir o actuar ahora? Si no, plegado o fuera (la lectora es experta en PPC).
2. ¿Cabe en su presupuesto de palabras (`SKILL.md` §2)?
3. ¿Usa la palabra del glosario?
4. ¿Dice qué pasa al pulsar?
5. ¿Promete algo que el código no cumple?
