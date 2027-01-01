# Brain lleva una marca: el piloto automático
**Fecha:** 2027-01-01  
**Rama:** feature/marca-a-piloto  
**Commit:** ver el registro de Brain (805d285f y sus dos correcciones)

## Qué se construyó
- `lib/seo/piloto/{rules,piloto}.ts`: el piloto por cliente, sus frenos y lo que no repite.
- `lib/web/runs/{motor,register}.ts`: una cosa por web a la vez, reserva propia de IA y caducidad a los siete días. «De estreno» se cuenta en cada web.
- `lib/seo/tareas/ejecucion.ts`: pedir «para ver antes», bandeja, «unir» cuando una persona lo decidió, y rastro de lo cancelado.
- `app/(dashboard)/dashboard/seo/_ui/espera.tsx` y `projects/[projectId]/tareas/piloto.tsx`: «Brain te espera» y el interruptor.
- `lib/seo/alta`, `arranque`, `metodologia`, `expediente`, `competencia`, `demanda`: una web sin servicios trabaja por temas.
- `lib/seo/estrategia`: caso `en_frio`, para proponer sin Search Console.
- `lib/seo/mapa/mapa.ts`: sin Search Console se salta, no falla.

## Migraciones aplicadas
`0129_piloto.sql`:
```sql
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_on" boolean DEFAULT false NOT NULL;
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_user_id" integer;
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_by" varchar(120);
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_at" timestamp;
ALTER TABLE "seo_project_settings" ADD COLUMN IF NOT EXISTS "pilot_note" varchar(300);
ALTER TABLE "seo_tasks" ADD COLUMN IF NOT EXISTS "exec_tries" jsonb DEFAULT '[]'::jsonb NOT NULL;
```

## Decisiones técnicas tomadas en auto mode
Protocolo de decisión en [PLAN-MARCA-ENTERA](../web/habilidades/PLAN-MARCA-ENTERA.md): cuatro miradas, alternativas descartadas y auditoría de Fable 5.2 («seguir con cambios», todos aceptados).
- El piloto vive en SEO y pide por el núcleo; el hueco de la web lo decide el módulo Web. Ningún módulo importa al otro.
- Con «unir» aceptado quedan marcados la copia, el traspaso y la redirección. Cambiar los enlaces internos sigue abierto, porque Brain no lo hace ahí.
- El primer día del piloto no se mueve al apagarlo y encenderlo.

- Revisión de código, dos vueltas bloqueadas: el piloto repetía lo que una persona había quitado de un trabajo, y después lo mismo con páginas nuevas. Ahora recuerda cada página por receta; las nuevas, por tema y zona.
- Diseño: aprobado en la segunda vuelta, con todo corregido.

## Qué verificar manualmente
- «Qué hacer» de DecoranWo: encender el piloto y ver que lo preparado sale en «Brain te espera», sin cambios en la web.
- Mi día: la misma lista, con el cliente.

## Pendientes detectados
- BRAIN-MARCA. Base `7937592a`. Sin mirar en navegador hasta publicarlo: se mira en producción con las dos webs de prueba.
- Siguiente: tanda B (tipo de negocio, un botón hasta la estrategia, medir contactos).
- Modelos: construye Opus 5.6; revisan Sonnet 5.6 (código) y Fable 5.2 (diseño). Veredictos, en el registro de Brain.

Mapa Visual: pieza nueva «Piloto automático de un cliente»; la comprobación pasa.
