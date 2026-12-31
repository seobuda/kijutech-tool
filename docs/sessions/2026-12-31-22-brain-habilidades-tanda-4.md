# Brain: habilidades probadas en webs reales y plugin 2.1.1
**Fecha:** 2026-12-31  
**Rama:** feature/habilidades-pruebas-reales  
**Commit:** 0e13f182

## Qué se construyó
- `lib/web/runs/entorno.ts` (nuevo): Brain vuelve a preguntar al plugin su versión y sus permisos cada seis horas, al probar la conexión y antes de decir que no sabe.
- `lib/web/habilidades/estructura/menu`: de varios menús, elige el que se ve en la cabecera; si es del maquetador, lo dice.
- `lib/web/habilidades/tienda/categoria` y `lib/web/runs/motor.ts`: si la plantilla no enseña la descripción, se quita sola.
- `lib/web/habilidades/idiomas/traducir`: tercer intento solo con lo que falta, cada texto con su motivo, y dice cuál se atasca.
- `lib/web/habilidades/tecnico/canonical`: corrige la página que señala una dirección vieja suya.
- `lib/web/habilidades/contexto.ts`: se escribe con la marca de cada web, no solo con el nombre del cliente.
- `lib/web/diagnostico/motor.ts`: el aviso de página sin traducir se cierra si la página ya no existe.
- `app/(dashboard)/dashboard/webs/trabajos/page.tsx`: los ensayos salen aparte de «Te toca mirar».
- Plugin 2.1.1, firmado: al guardar en Elementor no cambia columnas que nadie pidió, y un rechazo dice qué difiere.
- Doce habilidades pasan a «probada»: respuesta, nombres, unir, página de servicio, de zona y de campaña, menú, migas, medir contactos, imágenes, actualizar y recuperar.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Qué es «probada»**: hecha, vista en la web pública y deshecha en una web real. Sus tres primeros trabajos en cada web se siguen aprobando antes. Las que no han completado el ciclo siguen en prueba.
- **Categoría que no se ve**: se deshace en vez de dejar un texto invisible.
- **Ensayos con personas o reseñas inventadas**: solo se prepararon, no se publicaron.

## Qué verificar manualmente
- Webs → Trabajos de Brain: los ensayos ya no salen en «Te toca mirar»; están dentro de «Ensayar un trabajo».
- Una tarea de SEO de un cliente con la web conectada: las doce habilidades ya se ofrecen.

## Pendientes detectados
- **Sección nueva en Elementor**: la causa del rechazo en decoranwo.com no está demostrada. La 2.1.1 arregla un fallo reproducido que da el mismo error y dirá qué difiere si se repite.
- Repetir en real traducir y canonical.
- Construyó Opus 5.6. El plugin lo revisó Sonnet 5.6 sobre `12c37181`: aprobado. La revisión de código y la de diseño de la entrega quedan en el registro de Brain.
- Pruebas del plugin, informadas por el agente que lo construyó: 432, 1183, 764 y 18 bien, 0 mal.
- Lo que falta por construir, sin aprobar: [QUE-FALTA](../web/habilidades/QUE-FALTA.md).
