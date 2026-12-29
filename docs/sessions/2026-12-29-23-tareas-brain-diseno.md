# Tareas en Brain: diseño fijado
**Fecha:** 2026-12-29  
**Rama:** feature/tareas-brain  
**Commit:** ef6bd718 (base; la sesión solo añade documentos)

## Qué se construyó
Nada de código. Se fijó el diseño que Enric aprobó por partes:
- `docs/tareas/ESPECIFICACION-TAREAS.md`: mejoras, orden, criterios y dudas.
- `docs/tareas/maqueta-tareas-v2.html`: copia de la maqueta.
- `docs/SEGUIMIENTO.md`: fila TAREAS-BRAIN.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- El orden de construcción (T1 a T5) y dejar la columna Avance para T3, cuando haya puntos guardados.
- Conservar el límite de tres tareas por cliente y día, que la maqueta no refleja.

## Qué verificar manualmente
Leer la especificación y abrir la maqueta.

## Pendientes detectados
- **TAREAS-BRAIN**, base `ef6bd718`. Próxima acción: construir T1 cuando Enric lo diga.
- Fallo existente: `listTasks` corta en 500 mezclando abiertas y terminadas. Se corrige en T1.
- Sin pasar por `auditor-ux`: se audita al construir. No se han ejecutado pruebas, al no haber código.
