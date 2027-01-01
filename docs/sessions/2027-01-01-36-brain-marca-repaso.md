# Repasar lo que no ha ido bien, y lo que Google marca con error
**Fecha:** 2027-01-01  
**Rama:** feature/marca-h-repaso  
**Commit:** d6755d9d6be6283aa7197e3ef3893067312fb540

## Qué se construyó
Encargo BRAIN-MARCA, tanda H (primera parte) y resto de D, base `299995ce`. Construye Opus 5.6.

- **Un cambio que ha ido peor abre un repaso** (`lib/seo/medir/repaso.ts`): si a los 56 días o más la página va peor que el resto de la web, sale la tarea «Repasar un cambio que no ha ido bien». Dice qué se cambió, cuándo y cuánto ha bajado. Deshacer o mejorar lo decide una persona.
- **Datos que Google marca con error** (`lib/seo/indexacion/rules.ts`, `erroresRicos`): un aviso por tipo de dato, con las páginas y lo que dice Google.
- **Mapas del sitio en Google** (`fallosDeMapas`): avisa si da errores o si Google lleva más de 45 días sin leerlo.
- `lib/agentes/metrics.ts`: lectura de los mapas enviados en Search Console. Solo lectura.
- Técnicas nuevas `repasar_cambio` y `datos_marcados`, con su guía para la tarea.
- Salud web: matices de la última revisión (flecha del desplegable, «que no están», fecha con etiqueta y lo que Google no aclara aparte).
- Un aviso de bloqueo ya no se cierra porque la página se haya estropeado más.

Mapa Visual actualizado en los pasos de indexación y detectores. Comprobación pasada.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El repaso espera a los 56 días** y pide una medición válida y sin otros cambios a la vez. A los 28 días puede ser el vaivén normal.
- **Repasado es repasado:** medir otra vez a los 90 días no lo reabre.
- **Que no haya ningún mapa enviado no avisa.** Google solo lista los de esa misma propiedad: daría falsas alarmas. Si falta en la web, ya lo dice la auditoría.
- **Un error que deja de salir solo se cierra si se ha mirado al menos la mitad de la web.**
- **Brain no deshace solo:** la bajada puede ser por otra causa.

## Qué verificar manualmente
- En un proyecto con Search Console, Salud web: el bloque de páginas en Google y su lista.
- Si sale «Repasar un cambio que no ha ido bien», que el cambio, la fecha y la cifra cuadran.

## Pendientes detectados
- Sin ver con datos reales: las webs de prueba no tienen Search Console conectado, y un repaso necesita 63 días desde el cambio.
- Sin verificar si el permiso actual de Google deja leer los mapas. Si no deja, no avisa de nada y queda en los registros.
- Los avisos de indexación anteriores a la migración no guardan su motivo: esperan a que Google tenga la página.
- Siguen en la tanda H la mudanza de direcciones y la publicación detectada sola.
