# Borrador para auditar: Brain por habilidades

## Problema
Brain hoy tiene 10 recetas para trabajar en webs (lib/web/runs/recetas.ts, 457 líneas) con su conocimiento repartido entre
recetas.ts, rules.ts, ia.ts (web) y ejecutor.ts, plan/rules.ts, estrategia/* (SEO). Va a crecer a unos 40 trabajos: SEO, diseño,
conversión, velocidad, mantenimiento… Enric pide: un índice general, una carpeta por área y dentro habilidades con SKILL.md y
CLAUDE.md, un solo agente que carga la que toca, poder mejorar una sin tocar otras, y gastar menos crédito. Jesús aprueba todo.

## Hipótesis
```
lib/web/habilidades/
  INDICE.md            generado: áreas, habilidades, cuándo usar cada una
  CLAUDE.md            cómo se crea y se mejora una habilidad (para Claude Code)
  registro.ts          registro tipado, único sitio que las conecta
  enlazado/            un área
    AREA.md            qué se revisa SIEMPRE de esta área y cómo se prioriza (lo lee la estrategia)
    CLAUDE.md          para quien programa: qué toca, sus pruebas, límites
    enlaces-internos/  una habilidad
      SKILL.md         lo que lee Brain al hacer el trabajo: cuándo, cómo decide, reglas, ejemplos buenos y malos, qué no
      referencia/*.md  detalle que se carga solo si hace falta
      receta.ts        planificar, comprobar, deshacer (código, sin IA cuando se pueda)
      casos.json       examen: ejemplos con respuesta esperada
```
- SKILL.md con cabecera: name, description, area, quien (brain|persona|mixto), antes (se aprueba antes), modelo, se_apoya_en[], afecta_a[].
- Tres niveles de carga (Agent Skills de Anthropic): índice → SKILL.md → referencia. Cada llamada recibe reglas comunes + UNA habilidad.
- Un solo agente (motor actual lib/web/runs/motor.ts). Sin agente por área. La elección de habilidad la hace el código
  (tipo de tarea → habilidad); la IA solo elige cuando la petición es libre (texto o audio).
- Sin la API de Skills de Anthropic ni contenedor: se cargan los .md con nuestra pasarela (callAI), que admite varios proveedores.
- Contrato en el núcleo `lib/core/habilidades.ts` (como executions.ts): Web registra; SEO y estrategia leen el índice por él.
- Se guarda habilidad y versión (hash del contenido) en cada trabajo. Panel sencillo: por habilidad, aprobados, corregidos y deshechos.
  Las correcciones de Jesús («Pedir otra cosa») se guardan por habilidad como material para mejorarla.
- Cambiar una habilidad: su rama, su examen, sus pruebas; volver a la versión anterior de esa sola.
- Prueba que falla si: falta un archivo, una relación apunta a algo inexistente, SKILL.md pasa de 200 líneas, dos descripciones se pisan,
  una habilidad importa a otra, o un tipo de tarea no tiene habilidad.
- Migración sin romper: se mueven las 10 recetas actuales una a una con comportamiento idéntico (mismas pruebas) y luego se añaden nuevas.

## Áreas (12)
1 Estrategia y negocio · 2 SEO técnico · 3 Arquitectura y enlazado · 4 Contenido · 5 SEO local · 6 Autoridad (enlaces externos, reseñas) y
presencia en respuestas de IA · 7 Diseño y experiencia · 8 Conversión · 9 Velocidad y móvil · 10 Mantenimiento y seguridad ·
11 Accesibilidad y legal · 12 Medición.
Hoy la estrategia SEO ya revisa 11 áreas (lib/seo/estrategia/areas-rules.ts) y tiene 11 líneas de trabajo (playbooks.ts).

## Alternativas
A. Seguir como hoy (recetas.ts creciendo). B. Prompts en la base de datos editables desde el panel (ya existe para algunos).
C. Un agente por área. D. La hipótesis. E. API de Skills de Anthropic con contenedor.

## Dudas propias
- ¿Contenido en lib/web o en carpeta neutral, si SEO también analiza? - ¿12 CLAUDE.md es demasiado mantenimiento frente a uno común?
- ¿Ahorro real? Hoy cada llamada ya es corta: el ahorro viene de no crecer, de la caché y de resolver con código.
