# ¿Llegan los contactos? Plugin 2.3
**Fecha:** 2027-01-01  
**Rama:** feature/marca-n-formularios  
**Commit:** afb757443cdf137c49d924ca1579b9ee3addfe1e

## Qué se construyó
Encargo BRAIN-MARCA, base `aca6a313` (en producción). Construye Opus 5.6. Decisión y alternativas en [el plan](../web/habilidades/PLAN-FORMULARIOS.md), auditada por Fable 5.2.

**Plugin 2.3.0**
- `class-v21-correo.php`: cuenta por día los avisos de formularios que salen y los que fallan. Manda una prueba a un buzón fijo de Kijutech cuando Brain la pide. No guarda direcciones, asuntos ni textos. Grupo «Correo», apagado hasta que alguien lo enciende.
- `class-v21-salud.php`: dice si cada formulario avisa a una dirección fija, a una que depende de lo rellenado, a ninguna o si no avisa a propósito.

**Brain**
- `lib/web/correo/`: reglas, prueba semanal y consulta de dominios.
- `lib/core/capabilities.ts`: puerto `registerInboundProbe`. Los correos de prueba no se guardan ni gastan el tope de entrada.
- `lib/web/diagnostico/`: cuatro fallos nuevos (avisos que no salen, formulario sin destino, destino que no recibe y correo que no llega).
- Tarea nueva, «Hacer que lleguen los avisos del formulario», con su guía.
- Webs: botón «Probar el correo» y su resultado en la tarjeta.
- `lib/web/entradas.ts`: con pocas fotos para la portada, mira también el texto y los enlaces confirmados.
- Briefs: el aviso de «[verificar» solo sale si falta algún dato.
- Mapa Visual: paso «¿Llega el correo de la web?». Comprobación pasada.

## Migraciones aplicadas
Ninguna. El estado va en `web_sites.env`.

## Decisiones técnicas tomadas en auto mode
- **Brain se escribe a sí mismo antes de culpar a una web.** Si su buzón fallase, parecería que no llega ninguna.
- **Un aviso suelto que falla por la dirección no cuenta.** Suele ser un visitante que escribió mal su correo.
- **Tarea propia y no «mantenimiento».** Perder contactos no puede ir con las copias.
- **Un formulario que no está en ninguna página no abre fallo.**

## Qué verificar manualmente
- En WordPress → Ajustes → Kijutech Connector, encender «Correo». En Brain → Webs, «Probar conexión» y «Probar el correo».

## Pendientes detectados
- Gravity, Elementor Pro y Divi: sus señales no se han podido ver en su código. Si no se reconocen, no se cuentan.
- SPF y DKIM, y el formulario que deja de recibir.
- La prueba real en las dos webs, tras publicar.

## Revisiones
PENDIENTE
