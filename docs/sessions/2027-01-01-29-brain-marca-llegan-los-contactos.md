# ¿Llegan los contactos? Plugin 2.3
**Fecha:** 2027-01-01  
**Rama:** feature/marca-n-formularios  
**Commit:** c58d8cd1f63641c0e2008963b9c79bc6bd413c78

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
- Briefs: «Revisar en Artículos» lleva lo redactado a Artículos. Antes, un borrador creado desde aquí no se podía revisar ni publicar en Brain. Visto al usarlo con «habitación infantil».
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
Primera vuelta, sobre `efe23b01`:
- `revisor-codigo` (Sonnet 5.6), CORREGIR. Un servidor de correo que no contesta dejaba la prueba en el aire para siempre. Un fallo se cerraba solo a los 30 días sin formularios. «Conectar» borraba la prueba en curso. Dos pruebas a la vez podían pisarse. Los cuatro están arreglados, con su prueba.
- `auditor-ux` (Fable 5.2), APROBAR, con seis mejoras de texto aplicadas.

Segunda vuelta, sobre `c469dc76`:
- `revisor-codigo`, CORREGIR. Un borrador creado desde Briefs podía publicarse con datos «[verificar». Ahora se lee el texto de WordPress al revisar y al publicar. Además, un cortafuegos parecía un correo colgado y un brief rechazado se quedaba sin salida.
- `auditor-ux`, APROBAR.

Tercera vuelta, sobre `3e58415b`: los dos aprueban. `revisor-codigo` pidió mirar también la descripción para Google: hecho. El veredicto de la versión publicada queda en el registro de Brain.
