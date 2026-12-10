# Noche del 11 dic: cierre de los bloques A-H (orquestación y fusiones)
**Fecha:** 2026-12-11  
**Rama:** feature/agencia-autonoma  
**Commit:** d1f0901

Documento de la sesión que orquestó la noche: lanzar cada bloque con un subagente Opus en su worktree, revisar con otro
modelo (Sonnet o Fable), fusionar en `feature/agencia-autonoma` y comprobar tras cada fusión. El detalle de cada bloque
está en su propio documento de sesión; el resumen para Enric, en `docs/INFORME-NOCHE-11DIC.md`.

## Qué se construyó
- **Bloque A**: agencia autónoma, fases 1-4 y tope duro de gasto (G4). Documentos de sesión de cada fase; ESTADO §6.106-6.109.
- **Bloque B**: `tests/simulacion-mes-agencia.test.ts` y `docs/SIMULACION-MES-AGENCIA.md`; 3 fallos del bloque A arreglados.
- **Bloque C**: `docs/ux/PRUEBAS-UX-PERFILES-11DIC.md` (12 perfiles, 26 tareas, 24 hallazgos, juez Fable) y arreglos
  confirmados (`fix/ux-perfiles-11dic`, ESTADO §6.114).
- **Bloque D**: módulo `lib/web/**`, plugin `integrations/wordpress-connector/`, pantalla Clientes → Webs gestionadas;
  revisión final de Sonnet (`docs/web/REVISION-SONNET-AGENTE-WEB.md`) y sus arreglos (`fix/web-revision`).
- **Bloque E**: arreglos [FUERA] de `docs/AUDITORIA-SEGURIDAD-11DIC.md` (`lib/operaciones/owner-guard.ts`, webhook de
  Telegram, M1-M10).
- **Bloque F**: zona horaria de Ads en Cartera y Hoy, Hoy 40 → 24 consultas, guarda de la prueba de restauración, §16.
- **Bloque G**: vídeos de ClickUp → borradores de Conocimiento (sin lanzar).
- **Bloque H**: base dentro de la fase 4 (objetivos con juez, `projects.is_own`, pasos SEO).
- **Revisión global** (Sonnet sobre `main...feature/agencia-autonoma`) y sus 6 arreglos (`fix/revision-global-noche`).
- Esta sesión, directamente:
  - `tests/auditoria.test.ts` se salta `.claude/worktrees` y `.env` (como `.dockerignore`);
  - `scripts/rotate-encryption-key.js` cubre los secretos del módulo Web;
  - `tests/agentes.test.ts` y `tests/organigrama.test.ts` puestas al día (G3 y departamento «web»);
  - `docs/INFORME-NOCHE-11DIC.md`, registro de avance en `docs/PLAN-NOCHE-11DIC.md`.

## Migraciones aplicadas
Todas aditivas, aplicadas en local con backup previo en `backups/` (ninguna en producción). El SQL completo de cada una está
en su archivo y en el documento de sesión de su bloque:
- `0103_agencia_fase1.sql`, `0104_agencia_fase2.sql`, `0105_agencia_fase3.sql`, `0106_agencia_fase4.sql`, `0108_kb_videos.sql`.
- `0109_web_agente.sql` (era la 0102; tablas `web_settings`, `web_credentials`, `web_sites`, `web_operations`, todas con
  `IF NOT EXISTS`).
- `0110_seguridad_webhook_telegram.sql` (era la 0107):
  `ALTER TABLE "ops_telegram_config" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);`

## Decisiones técnicas tomadas en auto mode
- **Renumerar al fusionar** las migraciones de ramas paralelas (0102 → 0109, 0107 → 0110) con `when` creciente: Drizzle se
  salta sin avisar una migración con un `when` menor que la última aplicada. Las dos son idempotentes, así que repetirlas
  en local no hace nada.
- **No editar migraciones ya aplicadas**, ni siquiera un comentario (se revirtió un cambio en la 0103).
- **App aislada para el bloque C:** contenedor `kijutech_ux` con una copia saneada de la base, otra clave de cifrado y
  `APP_ROLE=web`, en `127.0.0.1:3100`. Así no podía mandar nada fuera ni chocar con el bot de producción. Contenedor ya
  retirado; la base `kijutech_ux` queda en local.
- **Auditoría estática:** se salta lo que `.dockerignore` deja fuera de la imagen, porque con el repo montado fallaba por
  copias de trabajo antiguas. No cambia lo que se audita en la imagen que se despliega.
- **No se cambió:**
  - el naranja de marca (H-01);
  - la redirección por permisos (`lib/auth/`);
  - el tope en ráfagas (decisión de diseño de un control de seguridad).
  Quedan para Enric en el informe.
- **Arreglos de usabilidad en `globals.css` y en el app-shell:** se fusionaron en la rama de la noche, que no es `main`, y
  quedan marcados para que Enric los apruebe antes de pasarlos a `main`.

## Qué verificar manualmente
- Hoy y Cartera de Google Ads:
  - una cuenta de otra zona horaria no sale con «falta 1 día»;
  - la tabla de Cartera no desborda la página;
  - los colores verde, rojo y azul nuevos, en tema claro y en oscuro.
- Agentes → Aprobaciones, Calidad, Aprendizaje y Objetivos, con un admin: cargan y los interruptores están apagados.
- Clientes → Webs gestionadas: con el módulo apagado, crear o aplicar se niega con un mensaje claro.
- Tras desplegar con `--migrate`: Sistema → Telegram → «Activar webhook» (rota el secreto) y comprobar que el bot responde.

## Pendientes detectados
- 2 pruebas de `tests/ads-hallazgos.test.ts` fallan también en `main` (sin diagnosticar).
- `tests/http.test.ts` necesita la app arrancada: no se pasó.
- Tope en ráfagas, ejecutor humano robusto en webs de cliente, nombres de la API en el guion de Revisión de Ads y barra
  horizontal de Cartera: en el informe.
- Mapa Visual: actualizado en cada bloque; `node scripts/check-architecture-map.js` pasa tras cada fusión.
