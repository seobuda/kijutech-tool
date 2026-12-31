# Brain: secciones que se leen en cualquier web de Elementor
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-pruebas-reales  
**Commit:** 4b17b474

## Qué se construyó
- **Plugin 2.1.3** (`class-v21-secciones.php`, `class-v21-estilos.php`): en Elementor, la sección nueva copia la letra y el color de los títulos y textos de la página. En decoranwo.com el color principal es casi blanco y los títulos no se leían.
- El color de marca ya no puede ser un blanco roto ni un negro.
- `traducir` pasa a «probada» y avisa de que los campos del formulario se quedan en el idioma original.
- `lib/web/runs/rules.ts`: el trozo de texto citado no pierde su última palabra si cabe entero.
- Dos textos de pantalla más claros y la previsión de coste por cliente en `docs/web/habilidades/ESTADO.md`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **De dónde sale el color**: de lo que ya se ve en la página, sin contar las cajas con fondo propio. Si el del título y el del texto no se leerían sobre el mismo fondo, gana el que ya se usa allí.
- **Con unos colores de web normales no se fija ninguno**, para que la sección siga los cambios de estilo de la web.

## Qué verificar manualmente
- La sección en una web de Elementor: que los títulos se lean y la letra sea la de la página.

## Pendientes detectados
- Brain dio por buena una sección que no se leía: comprueba que el texto está, no cómo se ve. Mirar la página como una persona necesita las claves de Cloudflare que faltan en el servidor.
- Repetir la sección en decoranwo.com con la 2.1.3.
- Construyó Opus 5.6. Las revisiones quedan en el registro de Brain.
