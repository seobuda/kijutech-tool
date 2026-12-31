# Brain hace la tarea, la comprueba y la persona revisa
**Fecha:** 2026-12-31  
**Rama:** feature/brain-ejecuta  
**Commit:** f40036f0

## Qué se construyó
Protocolo pedido por Enric el 30 dic: todo lo que pueda hacer la IA lo hace Brain con un botón, lo comprueba y queda pendiente de
revisar. Diseño en [DISENO-EJECUCIONES](../web/DISENO-EJECUCIONES.md).

- `lib/core/executions.ts`: contrato por el que un módulo pide un trabajo a otro. `lib/core/project-web.ts`: la web de un proyecto.
- `lib/web/runs/`: motor (una página cada vez, con frenos y deshacer), recetas, reglas, IA, cliente del plugin y conexión.
- `lib/web/runs-actions.ts`: lo que decide una persona. Todo pide el permiso `seo`.
- `lib/seo/tareas/ejecutor.ts`: quién hace cada tipo de tarea. `ejecucion.ts`: pedir y escuchar. `dueno.ts`: «Que lo vea Enric».
- `lib/seo/estrategia/web-lista.ts`: la estrategia no se pone en marcha hasta conectar la web.
- `app/(dashboard)/dashboard/webs/trabajos` y `webs/conectar`: revisar un trabajo y conectar una web.
- `app/(dashboard)/dashboard/seo/_ui/brain.tsx`: el botón y el avance en la ficha de la tarea.
- `app/(dashboard)/dashboard/usuarios`: cambiar el rol de alguien. Rol nuevo, responsable de SEO y webs.
- `integrations/wordpress-connector`: plugin 2.0, protocolo en [PROTOCOLO-CONECTOR-2](../web/PROTOCOLO-CONECTOR-2.md).
- `app/api/conector/wordpress`: descarga del plugin firmado.
- Pruebas: `tests/conector-descarga.test.ts` (firma y contenido del zip), `tests/web-runs.test.ts`, `tests/web-runs-vivo.test.ts` (WordPress de verdad, a petición), `tests/seo-ejecutor.test.ts`.

## Migraciones aplicadas
`0127_ejecuciones.sql`, aditiva. Aplicada en local tras copia (`backups/backup_pre_ejecuciones_20261230.sql`). SQL completo en
[el archivo](../../lib/db/migrations/0127_ejecuciones.sql): tablas `web_runs` y `web_run_items`; columnas nuevas en `web_sites`
(`project_id`, `exec_enabled`, `recipes_off`, `env`, `checked_at`) y `seo_tasks` (`exec_ref`, `exec_state`); rol `responsable_seo`.

## Decisiones técnicas tomadas en auto mode
- Alternativas y auditoría del diseño: apartados 2 y 9 del diseño.
- Enlaces, títulos, encabezados y textos de imágenes se revisan después. Redirigir, retirar y mejorar textos se aprueban antes.
- Tope de IA por trabajo (2 $) y al día (5 $), además del general.
- Dar por bueno un trabajo usa el mismo camino que marcar la tarea hecha: SEO la vuelve a comprobar por su cuenta.
- Una web en pausa aceptaba cambios por el camino antiguo. Corregido.
- La clave que firma el plugin está fuera del servidor y del repositorio.

## Qué verificar manualmente
1. Webs → Ajustes: encender y pasar a modo real.
2. Webs → Conectar una web, con la web de la agencia.
3. Una tarea de SEO → «Que lo haga Brain» → revisar → deshacer.
4. Usuarios: dar a Jesús el rol de responsable de SEO y webs.

## Pendientes detectados
- ID: BRAIN-EJECUTA. Base `dbe42fba`.
- Falta estrenarlo en la web de la agencia (dirección y acceso, Enric). Ninguna web de cliente hasta que lo diga.
- Sin construir: páginas nuevas, unir, menús, datos estructurados, idiomas, capturas y la versión por audio.
- Capturas de Cloudflare: faltan el permiso y el número de cuenta (Enric).
- Guardar una copia de `C:\Users\seobu\.kijutech\` fuera del ordenador (Enric).
- Plugin sin probar: Divi real (simulado), WPML/Polylang, multisitio y plugins de caché. Estrenar Divi en una página sin importancia.
- Las webs con el plugin 1 necesitan subir el zip 2.0 una vez; después se actualizan solas.
- Si cambia el plugin: subir la versión y `KIJU_FIRMA=<semilla> bash integrations/wordpress-connector/tools/empaquetar.sh`.
- La duración real de un trabajo largo se sabrá al estrenarlo.

## Revisiones
- Construye Opus 5.6.
- `revisor-codigo` (Sonnet 5.6): sobre `10f12d6f`, no aprobado, con cuatro fallos graves. Sobre `b0ec4dee`, aprobado y con los graves resueltos.
- `auditor-ux` (Fable 5.2): sobre `10f12d6f`, sin hallazgos altos. Aplicadas sus mejoras de gravedad media y casi todas las bajas.
- La batería completa sobre `b0ec4dee` dio un fallo (permisos no visibles para la auditoría), corregido en `1b3076bc`.
- Sobre `7870ecb7`: `auditor-ux` aprueba (una mejora media, hecha en `f40036f0`). `revisor-codigo` no aprueba: si otro plugin fallaba después de guardar, el cambio quedaba puesto sin poder deshacerse. Reproducido y corregido en `f40036f0`, también en el texto alternativo de imágenes.
- Plugin contra WordPress real en local: 14 de 14 desde Brain y 678 comprobaciones propias, sin fallos.
- El dictamen sobre la versión que se publica está en el registro de `scripts/brain.py`.
