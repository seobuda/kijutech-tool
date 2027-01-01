# Marca entera: Brain resuelve solo las direcciones rotas
**Fecha:** 2027-01-01  
**Rama:** feature/marca-c-rotas  
**Commit:** ver el registro de Brain (rama desde 397164d1)

Encargo: BRAIN-MARCA. Construye Opus 5.6.

## Qué se construyó
El piloto preparó su primera tarea en decoranwo.com, «Arreglar 5 páginas que dan error», y dejó las cinco a una persona. Una era una dirección interna de Cloudflare.

- `lib/web/habilidades/tecnico/rotas/habilidad.ts`: página parecida; si no, la sección de la que colgaba; si no, se quitan de los textos los enlaces que llevan a ella.
- `lib/seo/tareas/origenes.ts` y `ejecucion.ts`: cada dirección rota va con las páginas que la enlazan.
- `lib/web/runs/borrador.ts` y `motor.ts`: los enlaces se buscan por su contenido justo antes de escribir. El plugin los identifica por posición y dos arreglos en la misma página chocaban.
- `lib/core/crawl-extract.ts`: `/cdn-cgi/` no es una página.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La primera versión (71f27568) creaba una entrada por página de origen. `revisor-codigo` la bloqueó: podía quitar un enlace a una página recuperada entre la preparación y el visto bueno. Ahora cada dirección decide, comprueba y deshace sus propios enlaces, y se vuelve a mirar al publicar.
- Lo que WordPress guarda sin publicar, los archivos y lo que enlazan más de 25 páginas lo decide una persona.
- Sin IA: un destino dudoso elegido por la IA sería peor que no llevarla a ningún sitio.

## Qué verificar manualmente
En decoranwo.com, la tarea «Arreglar 5 páginas que dan error»: qué propone para cada una y que los textos se entiendan sin el enlace.

## Pendientes detectados
- Plan de la tanda C en `docs/web/habilidades/PLAN-TANDA-C-VER.md`, sin construir.
