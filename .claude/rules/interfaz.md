---
paths:
  - "app/**/*.tsx"
  - "app/**/*.css"
  - "components/**"
---

# Cualquier pantalla de la plataforma: antes de cambiar una

Estás tocando interfaz. Vale para todas las áreas; en Google Ads manda además `.claude/rules/ads-ui.md`.

0. **Una sola columna izquierda y un solo tema** (regla de Enric, `CLAUDE.md`): los menús de un departamento van dentro de la
   columna global (`components/app-shell/`), nunca en otra al lado ni en su lugar. Nada de tema, colores, letra u hoja de
   estilos propios. Manda sobre cualquier maqueta. Lo comprueba `tests/plataforma-una-columna.test.ts`.
1. **Texto visible**: skill `contenido-interfaz`. **Aspecto**: skill `diseno-visual`.
2. **Flujos**: «Regla de UX mínima» de `CLAUDE.md` (crear, editar, eliminar, vacío, volver, guardar).
   **Confirmar o deshacer, en toda la plataforma:** lo reversible se hace y se ofrece deshacer; lo irreversible se confirma
   diciendo qué se pierde (`arquitecto-producto/referencia/formularios-navegacion.md` §2).
3. **Antes de fusionar, siempre, también en cambios menores**: skill `auditoria-ux` (agente `auditor-ux`) con el diff del rango
   exacto guardado en un archivo temporal (el auditor no ejecuta comandos), la lista de archivos y los criterios, sin el razonamiento del diseño. Sin su visto bueno registrado (`auditado-ux`), `deploy.sh` no despliega.
4. Si el auditor propone una línea `/design …`, enséñasela a Enric: solo una persona puede activar esa skill.
5. Cambio medio o mayor: además, `revision-visual` en el navegador, o decir qué no se pudo ver.
