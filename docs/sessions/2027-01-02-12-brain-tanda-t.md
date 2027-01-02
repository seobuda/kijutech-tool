# Tanda T: lo que sale al seguir haciendo de Jesús
**Fecha:** 2027-01-02  
**Rama:** feature/marca-t-sigue-jesus (encima de feature/marca-s-imagenes-rotas)  
**Commit:** pendiente

## Qué se construyó
- `lib/seo/salud/audit-rules.ts`: «contenido escaso» ya no sale en la categoría de un blog ni en páginas de trámite. En las de una tienda, sí.
- `lib/seo/mapa/rules.ts` y `mapa.ts`: antes de pedir una página nueva se mira si la web ya la tiene (dirección, título o H1). Si está, se refuerza esa.
- `lib/seo/plan/rules.ts`: «Crear una página sobre «X»» en vez de un título sin tema.
- `lib/seo/tareas/rules.ts`: «Toca un servicio» solo si de verdad lo es (valor 2 o más).
- `lib/seo/tareas/ejecucion.ts`: si la página ya existía, la tarea lo dice; antes hablaba de un borrador que no había.
- `lib/seo/tareas/ejecucion.ts`: productos, categorías, teléfonos y demás avisos del repaso ya no vuelven a encargar lo marcado como hecho. En DecoranWo pedía 14 productos con 9 terminados.
- `enlaces`: una frase sin repasar no se publica. `lib/seo/prepara/datos.ts`: la revisión trimestral calla los trabajos internos, como el informe.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Una página que ya trata el tema se reconoce con la misma idea que usa la habilidad de página nueva: lleva todas sus palabras. Así la tarea y Brain no se contradicen.

## Hecho en las webs de prueba
- MuyNoni: auditoría nueva (de 188 problemas a 28). 15 enlaces que daban un rodeo van directos, comprobados en la web. Un enlace interno nuevo.

## Qué verificar manualmente
- MuyNoni → Palabras → «Rehacer el mapa»: «radiofrecuencia corporal» sale como página por reforzar.

## Pendientes detectados
- Sin desplegar: espera a `auditor-ux` junto con R y S.
