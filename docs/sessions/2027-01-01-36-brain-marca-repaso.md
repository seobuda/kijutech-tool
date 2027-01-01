# Repasar lo que no ha ido bien, y lo que Google marca con error
**Fecha:** 2027-01-01  
**Rama:** feature/marca-h-repaso  
**Commit:** c52be43c08354c483ad8d46711c9df5d25f2f82d

## Qué se construyó
Encargo BRAIN-MARCA, tanda H (primera parte) y resto de D, base `299995ce`. Construye Opus 5.6.

- **Un cambio que ha ido peor abre un repaso** (`lib/seo/medir/repaso.ts`): si a los 56 días o más la página va peor que el resto de la web, sale la tarea «Repasar un cambio que no ha ido bien». Dice qué se cambió, cuándo y cuánto ha bajado. Deshacer o mejorar lo decide una persona.
- **Datos que Google marca con error** (`lib/seo/indexacion/rules.ts`, `erroresRicos`): un aviso por tipo de dato, con las páginas y lo que dice Google.
- **Mapas del sitio en Google** (`fallosDeMapas`): avisa si da errores o si Google lleva más de 45 días sin leerlo.
- `lib/agentes/metrics.ts`: lectura de los mapas enviados en Search Console. Solo lectura.
- **Artículos publicados a mano** (`lib/seo/contenido/briefs.ts`): ya se detectaban una vez al día; ahora también al acabar «Revisar la web». Si uno vuelve a borrador en WordPress, deja de medirse y vuelve a estar por publicar. Dos avisos de publicación a la vez ya no dan error.
- Técnicas nuevas `repasar_cambio` y `datos_marcados`, con su guía para la tarea.
- Salud web: matices de la última revisión (flecha del desplegable, «que no están», fecha con etiqueta y lo que Google no aclara aparte).
- Un aviso de bloqueo ya no se cierra porque la página se haya estropeado más.

Mapa Visual actualizado en los pasos de indexación y detectores. Comprobación pasada.

## Migraciones aplicadas
Ninguna.

## Revisiones
Primera vuelta sobre `89bf1342`, 1 ene 2027:
- `revisor-codigo` (Sonnet 5.6): aprobar con cambios. Cuatro medios, todos avisos que se cerraban sin estar arreglados. Corregidos, con prueba en base de datos.
- `auditor-ux` (Fable 5.2): con cambios. Un medio: en Salud web se cortaba lo que dice Google. Corregido, y cuatro de los bajos.

Segunda vuelta sobre `256f9a50`: `auditor-ux` aprueba. `revisor-codigo`, con un medio: la tarea no enseñaba todas las páginas afectadas. Corregido: un punto por página.

Tercera vuelta sobre `6cb7321f`: `revisor-codigo` aprueba. `auditor-ux`, con un medio: el mensaje se repetía en cada página y la cifra del conjunto parecía de cada una. Corregido: se dice una vez, en la primera.

Cuarta vuelta sobre `866615ff`: `auditor-ux` aprueba. `revisor-codigo` bloquea: si el texto se pasaba a una página que ya existía, el borrador sobrante hacía que dejara de medirse. Corregido: solo cuenta si lo que se mide es esa misma entrada, vista publicada antes. Además, una web que no contesta ya no retrasa las tareas.

## Decisiones técnicas tomadas en auto mode
- **El repaso espera a los 56 días** y pide una medición válida y sin otros cambios a la vez. A los 28 días puede ser el vaivén normal.
- **Repasado es repasado, cambio a cambio:** medir otra vez a los 90 días no lo reabre, y un repaso no cierra los demás.
- **Una medición posterior con otro cambio a la vez no cierra el aviso:** manda la última limpia.
- **Que no haya ningún mapa enviado no avisa.** Google solo lista los de esa misma propiedad: daría falsas alarmas. Si falta en la web, ya lo dice la auditoría.
- **Un error de datos solo se cierra si sus páginas se han vuelto a mirar y siguen en Google.** Un mapa reenviado y sin leer tampoco se da por bueno.
- **Brain no deshace solo:** la bajada puede ser por otra causa.

## Qué verificar manualmente
- En un proyecto con Search Console, Salud web: el bloque de páginas en Google y su lista.
- Si sale «Repasar un cambio que no ha ido bien», que el cambio, la fecha y la cifra cuadran.

## Pendientes detectados
- Sin ver con datos reales: las webs de prueba no tienen Search Console conectado, y un repaso necesita 63 días desde el cambio.
- Sin verificar si el permiso actual de Google deja leer los mapas. Si no deja, no avisa de nada y queda en los registros.
- Los avisos de indexación anteriores a la migración no guardan su motivo: esperan a que Google tenga la página.
- Sigue en la tanda H la mudanza de direcciones, con una operación nueva en el plugin: [decisión y auditoría](../web/habilidades/PLAN-MUDANZA-Y-PUBLICACION.md).
