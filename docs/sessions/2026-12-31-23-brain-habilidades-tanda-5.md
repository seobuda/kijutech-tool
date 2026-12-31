# Brain: secciones en Elementor, traducir y pantallas más claras
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-pruebas-reales  
**Commit:** ed577b89

## Qué se construyó
- **Plugin 2.1.2** (`class-v2-documento.php`): un icono propio de Elementor cuenta como igual aunque cambie el orden de sus datos. Elementor lo rehace en cada guardado y el plugin rechazaba el cambio.
- `lib/web/habilidades/idiomas/traducir/comparar.ts`: un lema con todo en mayúsculas ya no hace pasar sus palabras por nombres propios.
- Canonical y cadenas pasan a «probada».
- `trabajos/[id]`: las páginas en borrador se abren directamente en el editor de WordPress.
- `trabajos/page.tsx`: los ensayos van antes de «Terminados» y se ven los últimos cerrados.
- `lib/web/runs/entorno.ts`: con los trabajos en webs apagados, no se pregunta a ninguna web.
- Motivos más claros en traducir, canonical, categoría, sección y permisos del plugin. El trozo de texto que se cita empieza en palabra entera.
- Salud web: la explicación de «Hallazgos abiertos», más corta.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Iconos de Elementor**: solo se acepta otro orden de los datos con nombre y el número como texto o entero. Si cambia la dirección del icono, o Elementor lo vacía porque el archivo ya no existe, se sigue rechazando.
- **Nombres propios**: hace falta alguna palabra larga en minúscula en el mismo texto. A cambio, un nombre que solo salga en un lema no se protege por código; lo mira la segunda revisión.

## Qué verificar manualmente
- Webs → Trabajos de Brain → un trabajo que crea páginas: «Abrir el borrador en WordPress».
- El móvil: las pantallas nuevas no se han visto por debajo del ancho de escritorio.

## Pendientes detectados
- Repetir en real la sección en decoranwo.com y la traducción, con la 2.1.2 instalada.
- «Textos de enlace» no tiene todavía un caso real resuelto.
- Construyó Opus 5.6. Las revisiones de código y de diseño quedan en el registro de Brain.
- Examen con IA de traducir tras el cambio: 6 de 6, 0,09 $.
- Lo que falta por construir, sin aprobar: [QUE-FALTA](../web/habilidades/QUE-FALTA.md).
