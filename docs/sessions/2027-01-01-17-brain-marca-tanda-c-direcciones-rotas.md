# Marca entera: direcciones rotas y resultados de Google envueltos
**Fecha:** 2027-01-01  
**Rama:** feature/marca-d-recorrido  
**Commit:** ver el registro de Brain (rama desde 397164d1)

Encargo: BRAIN-MARCA. Construye Opus 5.6.

## Qué se construyó
El piloto preparó su primera tarea en decoranwo.com, «Arreglar 5 páginas que dan error», y dejó las cinco a una persona. Una era una dirección interna de Cloudflare.

- `lib/web/habilidades/tecnico/rotas/habilidad.ts`: página parecida; si no, la sección de la que colgaba; si no, se quitan de los textos los enlaces que llevan a ella.
- `lib/seo/tareas/origenes.ts` y `ejecucion.ts`: cada dirección rota va con las páginas que la enlazan.
- `lib/web/runs/borrador.ts` y `motor.ts`: los enlaces se buscan por su contenido justo antes de escribir. El plugin los identifica por posición y dos arreglos en la misma página chocaban.
- `lib/core/crawl-extract.ts`: `/cdn-cgi/` no es una página.

### Resultados de Google que llegaban como «google.com»
Haciendo de Jesús, la búsqueda de competencia terminó sin ningún competidor en las dos webs, con 15 búsquedas pagadas en cada una. Desde finales de octubre de 2026 Google envuelve muchos resultados en `google.com/goto?url=…` y DataForSEO los entrega con dominio `google.com`. Un estudio externo mide cerca del 59 %. Afecta también a posiciones, briefs, intención y citas.

- `lib/agentes/goto-rules.ts` e `integrations.ts`: se piden resueltos (`resolve_goto_urls`), los que queden se resuelven con `goto_url_converter` y, si falta alguno, la web sale de la ruta visible. Si no se sabe, queda vacío: no se inventa.
- `lib/seo/competencia/`: cinco búsquedas a la vez; un fallo no cuenta como «no sale nadie»; con pocos competidores claros valen dos apariciones; si nadie se repite, se dice quién sale más.
- Tarjeta de direcciones rotas: un enlace por página donde se quita algo, y un motivo distinto por cada causa.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- La primera versión (71f27568) creaba una entrada por página de origen. `revisor-codigo` la bloqueó: podía quitar un enlace a una página recuperada entre la preparación y el visto bueno. Ahora cada dirección decide, comprueba y deshace sus propios enlaces, y se vuelve a mirar al publicar.
- Lo que WordPress guarda sin publicar, los archivos y lo que enlazan más de 25 páginas lo decide una persona.
- Sin IA: un destino dudoso elegido por la IA sería peor que no llevarla a ningún sitio.

## Qué verificar manualmente
En decoranwo.com, la tarea «Arreglar 5 páginas que dan error»: qué propone para cada una y que los textos se entiendan sin el enlace.

- En SEO → Posiciones de un cliente real: búsquedas que desde noviembre salgan como «no aparece» sin explicación. La siguiente medición debe corregirlas.

## Pendientes detectados
- El comportamiento real de `resolve_goto_urls` y del conversor está sin ver con una respuesta nuestra: se comprueba al publicar.
- En la cola de posiciones los que sigan envueltos tienen la web, pero no la página exacta.
- Un enlace que no se puede quitar en una página anula el de todas las de esa dirección. No deja nada a medias.
- Plan de la tanda C en `docs/web/habilidades/PLAN-TANDA-C-VER.md`, sin construir.
