# Investigación: Hermes Agent y conocimiento común para varios agentes

**Fecha:** 9 dic 2026. **Estado:** investigación. No se ha construido nada.
**Pregunta de Enric:** profundizar en Hermes, que «todo el mundo usa», en especial en la integración con Obsidian de la
última versión: guardar conocimiento en un sitio común que lean también Claude Code, Codex y otros agentes, como varios
empleados que conocen el contexto de toda la empresa. Nate Gentile usaría Outline en lugar de Obsidian.
**Método:** dos agentes Fable 5.2 en paralelo, con investigación web y fuentes primarias primero: Hermes (anexo A, unas
45 páginas) y conocimiento común (anexo B). Complementa `docs/INVESTIGACION-AGENTES-MERCADO.md`.

## Síntesis

**1. Qué es Hermes de verdad.** Agente de código abierto (MIT) de Nous Research. La v1.0.0 salió el 8 dic 2026, tiene
unas 270k estrellas en GitHub y un ritmo de versiones altísimo. Su propia política de seguridad dice que es «a
single-tenant personal agent»: un agente personal de un solo dueño. Dentro de un chat todos los usuarios tienen la misma
confianza, los perfiles no separan inquilinos y la única frontera de seguridad es el sistema operativo. Tiene tres avisos
de seguridad en tres semanas. Uno de ellos (2 dic) dejaba ejecutar comandos en el servidor a cualquier usuario del chat.
Las empresas que lo usan con equipos dan **una instancia por empleado** (Razorpay, 220+).

**2. La «integración con Obsidian».** No es una memoria nativa que guarde sola lo que aprende. Son skills (instrucciones
más acceso a archivos): la bóveda es una carpeta de Markdown, y el agente lee y escribe en ella cuando se le pide o cuando
lo manda una tarea programada. La novedad del 25 nov son los «conectores para agentes» que publicó Obsidian: el mismo
paquete de skills para Claude, Codex, Cursor, Hermes y otros. Por eso todos pueden leer la misma carpeta. Si alguien quiere
que el agente mantenga una wiki solo, existe la skill opcional `llm-wiki` (patrón de Karpathy): `index.md`, `log.md`,
fuentes crudas que no se tocan y revisión de contradicciones.

**3. Obsidian frente a Outline para un equipo.** Obsidian compartido no tiene permisos finos (todos igual que el dueño),
admite como mucho 20 colaboradores y no permite editar a la vez. Con datos de clientes es «todo o nada». Outline tiene
servidor MCP oficial desde feb 2026, permisos por colección e historial de revisiones, y cuesta unos 30-40 $/mes en la
nube para 10 personas. La intuición de Nate Gentile de usar Outline para equipos es correcta. No se encontró el vídeo de
Nate Gentile; los resultados apuntan a Nate Herk, que sí tiene un curso de Hermes. Si Enric pasa el enlace, se revisa.

**4. Lo que nos dice para nuestra herramienta.** Ya tenemos lo que Hermes no tiene (multiusuario, permisos por rol y
herramienta, aprobación por acción de negocio, presupuesto por agente, base de conocimiento con embeddings, exámenes de
prompts, auditoría). Lo que Hermes tiene y nos falta coincide con los puntos 9 a 11 del estudio anterior: skills que
escribe el agente con un curador, objetivos con juez y puertas de calidad, y tareas programadas sin IA.

**5. El «cerebro común» para Claude Code, Codex y Hermes.** Los dos informes llegan por separado a la misma
recomendación: **no montar una wiki aparte; abrir nuestra base de conocimiento con un servidor MCP propio.**
- Primero, solo lectura, con un token por agente que limite qué clientes ve.
- Después, escritura solo como propuesta, con procedencia (quién, cuándo y de qué fuente), que aprueba un humano.
- Lo que llega de fuera (correos de clientes) nunca entra directo al conocimiento de confianza (OWASP ASI06).
- Opcional: una exportación en un solo sentido a Markdown, para que Claude Code la lea sin red o para verla en Obsidian.

Así Claude Code, Codex, Cursor o un Hermes personal de Enric conocen el contexto de la empresa sin una segunda copia que
se desfase y sin sacar datos de clientes a una carpeta sin permisos.

## Opciones para decidir

| Opción | Qué es | Coste | Riesgo principal |
|---|---|---|---|
| A. MCP sobre nuestra base (recomendada) | Servidor MCP propio, solo lectura y luego propuestas | Desarrollo (días) | Superficie nueva que asegurar |
| B. Outline al lado | Wiki de equipo con MCP oficial; sincronización en un sentido desde nuestra base | 30-40 $/mes o un servicio más en el servidor | Dos sitios que se desfasan |
| C. Bóveda de Obsidian | Carpeta Markdown compartida | 0-50 $/mes | Sin permisos: datos de clientes expuestos |
| D. Hermes personal de Enric | Asistente en una máquina aislada, que lee la base por la opción A | 6-85 $/mes según el modelo | Que acabe con credenciales de clientes |
| E. No hacer nada | Seguir con los agentes propios | 0 | Claude Code y Codex sin el contexto de la empresa |

**Decisión de Enric (10 dic): la opción A queda como futura.** Hoy aporta poco: nuestros agentes ya leen las fichas y la base desde dentro, el equipo no produce con su propia IA y la base tiene poco contenido. Casos que la justificarían: el equipo redactando con Claude o ChatGPT y leyendo la ficha del cliente (tono, servicios, lo que no se dice), o un Hermes personal de Enric. Se prioriza la fase 0 de `docs/INVESTIGACION-AGENTES-MERCADO.md`.

Construir A es una decisión no trivial (endpoint nuevo, superficie de seguridad). Antes se pasa el protocolo de decisión
con su auditoría independiente.

**No verificado:** ver las listas al final de cada anexo. Destacan el vídeo de Nate Gentile, que la edición gratuita
autoalojada de Outline incluya el MCP y los precios de Hermes Cloud.

---

## Anexo A. Hermes Agent (informe completo)

## Hermes Agent: informe de investigación (9 dic 2026)

**Conclusión corta:** Hermes Agent es un agente **personal, de un solo dueño** (lo dice su propia política de seguridad). No sustituye a un sistema propio multiusuario con permisos, auditoría y datos de clientes. La "integración con Obsidian" no es una memoria nativa: son skills que leen y escriben archivos markdown cuando se les pide. Lo aprovechable son ideas (skills con mantenimiento, bucle de objetivos con juez, cron sin IA, wiki markdown compartida) y, si se quiere una wiki de equipo, Outline tiene servidor MCP oficial.

**Método y límites:** unas 45 páginas leídas, con fuentes primarias primero. Los resúmenes de cada página los hizo un modelo pequeño de extracción, así que las cifras exactas conviene confirmarlas en la URL citada. Lo no verificado va marcado y repetido al final.

---

### 1. Qué es, quién lo mantiene, madurez

- **Qué es:** agente de IA autónomo de código abierto, "the self-improving AI agent built by Nous Research". Corre en tu ordenador o servidor y se habla con él por terminal, app de escritorio/web o mensajería. Fuente: https://hermesagent.com/docs y https://github.com/NousResearch/hermes-agent
- **Dominio oficial:** `hermes-agent.nousresearch.com/docs` redirige (301) a `hermesagent.com/docs`, así que hermesagent.com es el sitio oficial. Hay muchos dominios parecidos no oficiales (hermesagents.net, hermes-agent.org, hermes-ai.net…).
- **No confundir con:** los modelos "Hermes" de Nous Research (ajustes de Llama). El agente no está atado a ningún modelo. Fuente: https://en.wikipedia.org/wiki/Hermes_Agent (el artículo lleva avisos de posible contenido generado por IA).
- **Quién lo mantiene:** Nous Research (EE. UU., fundada en 2023). Las exenciones de pruebas de la v1.0.0 las aprobó @teknium1. Fuente: https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.0
- **Licencia:** MIT. Fuente: repositorio de GitHub.
- **Versión actual:** **v1.0.0 "The Olympus Release", 8 dic 2026** (marcada Latest). Hay compilaciones canary casi diarias; la última vista es del 9 dic. Fuente: https://github.com/NousResearch/hermes-agent/releases
- **Ritmo de versiones:**
  - Primera versión: febrero de 2026 (Wikipedia).
  - v0.20.5: 19 ago. v0.21.1: 7 sep. v0.23.0: 5 nov (fecha de terceros). v0.23.5: 27 nov. v0.23.6: 1 dic. v1.0.0: 8 dic.
  - Es decir, de 0.1 a 1.0 en unos 10 meses, con parches semanales.
- **Tamaño de comunidad (página de GitHub):** 269,7k estrellas, 61,6k forks, 85.491 commits en `main`, más de 5.000 issues y más de 5.000 PR abiertos.
- **Actividad de la v1.0.0 (desde v0.23.0):** unos 22.110 commits, 5.345 PR fusionados (la mitad son entradas del catálogo de plugins) y unos 2.300 contribuidores.
- **Catálogo:** 2.918 plugins, 20 de ellos "Verified"; 44 skills incluidas y 141 opcionales. Fuentes: notas de v1.0.0, https://hermesagent.com/docs/reference/skills-catalog y https://hermesagent.com/docs/reference/optional-skills-catalog
- **Financiación:** 90 M$ anunciados el 7 oct 2026 (Nvidia, M12, Samsung, YC) para una versión "Hermes for Businesses". Fuente: Wikipedia y prensa secundaria; no lo comprobé en el blog de Nous.
- **Señales de inmadurez:**
  - La v1.0.0 salió **con dos comprobaciones de CI exentas** (e2e y paquete firmado de Windows x64).
  - Trae cambios incompatibles: firma de webhooks, seis plataformas chinas pasan a plugins, comandos renombrados.
  - Más de 5.000 issues abiertos.

### 2. Arquitectura

- **Lenguaje y forma:** Python. Una clase `AIAgent` compartida por CLI, gateway de mensajería, servidor ACP (editores), servidor API compatible con OpenAI, lotes y librería. Sesiones en SQLite con FTS5. Más de 70 herramientas en unos 28 toolsets. Fuente: https://hermesagent.com/docs/developer-guide/architecture
- **Dónde corre:**
  - Linux, macOS y WSL2 (instalador `curl | bash`), Windows nativo (PowerShell) y Android/Termux.
  - Imagen Docker oficial sin estado, con los datos en `~/.hermes` montado en `/opt/data`.
  - Hermes Cloud (gestionado por Nous).
  - Fuente: https://hermesagent.com/docs/user-guide/docker
- **Avisos de Docker:** nunca dos gateways sobre el mismo directorio de datos; SQLite en modo WAL se puede corromper en montajes virtiofs, NFS o SMB.
- **Dónde ejecuta comandos:** seis backends (local, Docker, SSH, Modal, Daytona, Vercel Sandbox) más plugins. El backend local **no tiene aislamiento**. Fuente: https://hermesagent.com/docs/user-guide/security
- **Modelos** (https://hermesagent.com/docs/integrations/providers):
  - **Claude:** sí, con `ANTHROPIC_API_KEY` (pago por token). El inicio de sesión con suscripción solo funciona con Claude Max y créditos extra comprados; Claude Pro no vale.
  - **OpenAI:** API directa o inicio de sesión con ChatGPT/Codex.
  - **Locales:** Ollama, LM Studio, vLLM, llama.cpp, LiteLLM.
  - **Otros:** OpenRouter, Bedrock, Vertex, Gemini, xAI, DeepSeek y Nous Portal ("300+ modelos", la vía recomendada por ellos).
  - **Requisito:** contexto mínimo de 64.000 tokens.
- **Canales:** más de 25 adaptadores. Telegram, Discord, Slack, WhatsApp (y Business Cloud API), Signal, correo, SMS, Matrix, Mattermost, Teams, Google Chat, Home Assistant, webhooks y más. Fuente: https://hermesagent.com/docs/llms.txt
- **MCP como cliente:** completo. stdio y HTTP, OAuth con PKCE, mTLS, filtro de herramientas por servidor, sampling y elicitation (ambos activos por defecto). Un servidor marcado `trust: untrusted` pide aprobación en cada llamada; hay `spend_limit` por servidor. Fuente: https://hermesagent.com/docs/user-guide/features/mcp
- **MCP como servidor:** ya no viene de serie; es el plugin `mcp-serve`. Expone las conversaciones de mensajería (listar, leer, esperar, enviar) y, opcionalmente, herramientas web, navegador, visión, skills y voz. Misma fuente.
- **Tareas programadas** (https://hermesagent.com/docs/user-guide/features/cron):
  - El gateway revisa cada 60 s. Los trabajos están en `~/.hermes/cron/jobs.json`, con un libro de ejecuciones en `executions.db`.
  - Horarios en lenguaje natural, expresión cron o fecha ISO.
  - Cada trabajo arranca una sesión nueva sin memoria de la conversación.
  - Se pueden adjuntar skills. Entrega a chat, canal, bandeja "Inbox" o chat de otro agente.
  - **Trabajos solo-script (`no_agent`): sin llamada al modelo y sin coste de tokens.**
  - En modo desatendido los comandos peligrosos se deniegan por defecto.
- **Subagentes** (https://hermesagent.com/docs/user-guide/features/delegation):
  - `delegate_task` crea hijos con contexto limpio; solo vuelve su resumen.
  - Hasta 10 en paralelo, profundidad 1 por defecto.
  - Se puede fijar un modelo más barato para todos los hijos (global, no por tarea).
  - Los hijos no pueden usar `memory`, `send_message` ni `cronjob_manage`.
  - Desde v1.0.0 **no hay tope de pasos por defecto**.
- **"Agentes" con nombre (Bot Mode, desde v0.21):** cada agente es un perfil aislado en `~/.hermes/profiles/<nombre>/` con su memoria, skills y credenciales. Salas de 2 a 6 agentes y mensajes entre agentes con tope de 4 saltos. Pensado para **un dueño con varios agentes**; la página no describe controles multiusuario. Fuente: https://hermesagent.com/docs/user-guide/bot-mode

### 3. Memoria

Fuente principal: https://hermesagent.com/docs/user-guide/features/memory

- **Dos archivos pequeños:** `MEMORY.md` (notas del agente, **2.200 caracteres**, unos 800 tokens) y `USER.md` (perfil del usuario, **1.375 caracteres**), en `~/.hermes/memories/`.
- **Cómo se escribe:** solo con la herramienta `memory` (`add`, `patch`, `remove`). El agente guarda por iniciativa propia preferencias, correcciones y convenciones; una revisión en segundo plano también puede guardar tras un turno.
- **Aprobación opcional:** `write_approval: true` deja las escrituras pendientes de aprobar.
- **Instantánea congelada:** la memoria se inyecta en el prompt del sistema una vez al empezar la sesión, para conservar la caché de prompt. Lo escrito a mitad de sesión no se ve hasta la siguiente.
- **Consolidación:** no es automática. Si se supera el límite, la herramienta da error y el agente debe compactar a mano. Recomiendan hacerlo al 80 %.
- **Búsqueda en conversaciones:** todo el historial está en `~/.hermes/state.db` con FTS5. Es búsqueda por texto, **sin embeddings ni resumen por IA**, de unos 20 ms. Devuelve los mensajes reales.
- **Seguridad:** las entradas se escanean buscando patrones de inyección o exfiltración y Unicode invisible antes de aceptarse.
- **Proveedores externos** (uno activo a la vez, además del integrado): Honcho, Mem0, Hindsight, OpenViking, Holographic, Supermemory y Memori. ByteRover y RetainDB salieron del núcleo en v0.23.6. **Ninguno es Obsidian.** Fuente: https://hermesagent.com/docs/user-guide/features/memory-providers
- **Plugin oficial "Memory Wiki":** vista de solo lectura, **sin IA**, de páginas por tema y diarios sacados del historial. No exporta a Obsidian. Fuente: https://hermesagent.com/marketplace/hermes-memory-wiki
- **Perfiles:** cada perfil tiene su memoria. No hay perfil por persona dentro de un mismo agente compartido, más allá del `USER.md` único.

### 4. Skills, Curator, Kanban y /goal

**Skills** (https://hermesagent.com/docs/user-guide/features/skills)
- Carpetas con `SKILL.md` (estándar agentskills.io) en `~/.hermes/skills/`.
- Carga progresiva: índice de nombres y descripciones (unos 3k tokens), luego la skill completa, luego un archivo de referencia.
- El agente **crea y parchea sus propias skills** con `skill_manage`, tras resolver un flujo de varios pasos, un error o una corrección del usuario.
- Un linter avisa pero no bloquea. `skills.write_approval` permite revisar antes (`/skills pending`, `diff`, `approve`).
- Fuentes de skills: oficiales, skills.sh, GitHub, ClawHub y otras. Se escanean al instalar; `--force` no puede saltarse un veredicto "dangerous".
- Crítica repetida en foros (fuentes secundarias, sin verificar): la autoevaluación es optimista y fija errores en skills, y a veces pisa ajustes manuales.

**Curator** (https://hermesagent.com/docs/user-guide/features/curator)
- Mantenimiento de las skills creadas por el agente. No borra nunca: lo peor es archivar en `.archive/`.
- **Fase 1, sin IA, siempre activa:** 14 días sin uso pasa a `stale`; 30 días, archivada. Respeta las fijadas y las que usa algún cron.
- **Fase 2, consolidación con IA, apagada por defecto:** un agente bifurcado fusiona o parchea skills solapadas. Cuesta de 50 a 100 llamadas por pasada.
- Se dispara por inactividad: cada 7 días y con 2 h de reposo.
- Copias antes de consolidar, vuelta atrás (`hermes curator rollback`) y **libro de cambios con hashes** (`.curator_ledger.jsonl`).
- `pin` impide archivar; `lock` impide que el agente toque la skill. La documentación avisa de que `lock` es una comprobación de política, no un aislamiento.

**Kanban** (https://hermesagent.com/docs/user-guide/features/kanban)
- Cola duradera en SQLite (`~/.hermes/kanban.db`).
- Estados: `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done`, `archived`.
- Un despachador dentro del gateway revisa cada 60 s, reclama tareas `ready` y lanza **un proceso por tarea** con el perfil asignado.
- Los trabajadores usan herramientas `kanban_*` (completar, pedir revisión, bloquear). Hay hilos de comentarios con humanos.
- Si una tarea se rebloquea varias veces igual, sube a `triage`. Código de salida 75 reencola (límite de uso); 78 bloquea (credencial rota).
- **Avisos:** las rutas del panel son "unauthenticated by design" y se enlazan a localhost; los "tenants" son solo un filtro blando.
- Desde v1.0.0, las activaciones desatendidas no pueden fusionar, publicar ni subir a `main`.

**/goal** (https://hermesagent.com/docs/user-guide/features/goals)
- Objetivo persistente dentro de **una sesión**.
- Tras cada turno, un modelo juez recibe el objetivo y los últimos 4 KB de la respuesta, y devuelve `done`, `continue`, `blocked` o `wait`. Si falta, Hermes se reenvía un mensaje de continuación.
- Tope de 20 turnos por defecto. Si el juez falla, se asume `continue`; el tope es el freno real.
- **Contratos de finalización:** resultado, verificación y condiciones de parada.
- **Puertas de calidad:** comandos de shell que deben salir con 0 antes de llamar al juez. `--freeze` evita que el agente edite sus propias pruebas.
- Coste: una llamada al juez por turno, de unos 200 tokens de salida.
- No crea tarjetas Kanban ni reparte a otros agentes. El juez puede equivocarse en ambos sentidos.
- **Esta función causó un fallo grave** (ver sección 6).

### 5. Obsidian, bóveda compartida, Outline y otras wikis

**Hallazgo principal:** no encontré en las notas de versión una "integración nativa con Obsidian" como memoria. La v1.0.0 solo menciona Obsidian como nuevo proveedor "Verified" del catálogo. Lo que existe son cuatro cosas distintas:

1. **Skill `obsidian` incluida de serie** (autor Teknium, v1.0.0, MIT). Fuente: https://hermesagent.com/docs/user-guide/skills/bundled/note-taking/note-taking-obsidian
   - Trata la bóveda como **carpeta de archivos markdown**. No necesita la app de Obsidian, ni MCP, ni plugin.
   - Lee, lista, busca por nombre o contenido, crea notas, añade texto con `patch` y pone `[[wikilinks]]`.
   - Configuración: variable `OBSIDIAN_VAULT_PATH` en `~/.hermes/.env`; si falta, `~/Documents/Obsidian Vault`.
   - **Cuándo escribe: solo cuando se lo pides** o cuando un cron o una skill se lo manda. No hay volcado automático de memoria a la bóveda.
   - Problema abierto: no valida ni muestra qué ruta usa (issue #29469, https://github.com/NousResearch/hermes-agent/issues/29469).

2. **Plugin oficial de Obsidian (la novedad reciente).** Fuentes: https://obsidian.md/help/connectors, https://hermesagent.com/marketplace/obsidian, https://github.com/obsidianmd/obsidian-skills
   - Obsidian publicó el 25 nov 2026 "conectores para agentes": un paquete de skills con licencia MIT.
   - Agentes compatibles: Claude, ChatGPT/Codex, Cursor, Copilot, Grok Bot, **Hermes**, Kiro, Muse, OpenCode y Antigravity.
   - En Hermes: `hermes plugins install obsidian` (publicado por obsidianmd, "Verified", v1.2.3).
   - **Son solo skills: sin servidor MCP, sin hooks, sin procesos de fondo.**
   - Contenido: `obsidian-markdown`, `obsidian-bases`, `json-canvas`, `obsidian-cli`, `obsidian-headless`, `defuddle` y `knap`.
   - `obsidian-cli` exige la app de escritorio abierta con la CLI activada. `obsidian-headless` exige Node 22 y suscripción a Sync o Publish.
   - Obsidian no tiene servidor MCP oficial, según prensa secundaria (https://news.sulat.com/2026/11/26/obsidian-connectors-agents/).
   - Aviso de Obsidian: las notas que lee el agente pasan por el modelo que uses.

3. **Skill opcional `llm-wiki`** (patrón de Karpathy, v2.2.0). Fuente: https://hermesagent.com/docs/user-guide/skills/optional/research/research-llm-wiki
   - El agente mantiene una wiki markdown en `WIKI_PATH` (por defecto `~/wiki`).
   - Estructura: `SCHEMA.md`, `index.md`, `log.md` (solo añadir), `raw/` (fuentes inmutables) y carpetas `entities/`, `concepts/`, `comparisons/`, `queries/`.
   - Escribe en tres momentos: al **ingerir** una fuente, al **responder** (archiva respuestas sustanciales) y al **revisar** (enlaces rotos, contradicciones, páginas huérfanas).
   - Se abre tal cual como bóveda de Obsidian.

4. **Comunidad:** `agentcairn`, un proveedor de memoria sobre bóveda markdown compartible con Claude Code, Codex y Cursor (https://agentcairn.dev/hermes/, sin verificar), y plugins de Obsidian que hablan con el gateway local (https://community.obsidian.md/plugins/hermes-agent).

**Patrón de "bóveda compartida"** (es convención de usuarios, no una función de Hermes):
- Una carpeta markdown sincronizada con Syncthing, git u Obsidian Sync.
- `INDEX.md` como centro, de unas 30 líneas con enlaces.
- Cada agente recibe en su archivo de instrucciones (`CLAUDE.md`, `AGENTS.md`, `SOUL.md`) una sección con la ruta y las mismas reglas: leer el índice al empezar, editar por líneas, no reescribir archivos enteros, releer antes de escribir, nada de credenciales.
- **No hay protocolo de coordinación.** Los conflictos de sincronización generan copias que el agente debe enseñar al humano, no resolver solo.
- Riesgos documentados por el autor: escrituras simultáneas que pierden cambios y agentes que "mejoran" archivos y pisan conocimiento.
- Fuente: https://dev.to/arasovic/sharing-memory-between-three-ai-agents-claude-code-codex-and-hermes-394h
- Otra guía confirma que Obsidian no es proveedor de memoria y que su parte multiagente es todavía un plan: https://zenn.dev/sora_biz/articles/hermes-vps-13-obsidian?locale=en

**Outline (getoutline.com):**
- **Tiene servidor MCP oficial.** Fuente: https://docs.getoutline.com/s/guide/doc/mcp-6j9jtENNKL
  - Dirección: `https://<subdominio>.getoutline.com/mcp`; en autoalojado, tu dominio más `/mcp`.
  - Transporte HTTP. Autenticación OAuth (por defecto) o clave de API como Bearer.
  - Capacidades: buscar, leer, crear y editar documentos.
  - Lo activa un administrador en Settings → Workspace → AI.
  - Instrucciones para Claude Code, Claude Desktop, Codex y Cursor.
- Los servidores comunitarios (Vortiago/mcp-outline, mmmeff/outline-mcp-server) recomiendan ya el oficial o están sin mantener.
- **Hermes no trae integración propia con Outline.** Se conectaría como cualquier servidor MCP HTTP en `mcp_servers`. No lo probé. Composio ofrece un conector de pago (https://composio.dev/toolkits/outline/framework/hermes-agent).

**Notion, Confluence y otras:** no hay skills incluidas ni opcionales para Notion, Outline, Confluence, Linear o Airtable. Sí hay `siyuan`, `llm-wiki`, `qmd` (búsqueda híbrida local) y `google-workspace`. Notion iría por MCP o por plugins del catálogo, que no pude listar porque la página se cortó.

### 6. Seguridad y riesgos

- **Modelo de confianza declarado** (https://raw.githubusercontent.com/NousResearch/hermes-agent/main/SECURITY.md):
  - "Hermes Agent is a single-tenant personal agent."
  - "The only security boundary against an adversarial LLM is the operating system." La puerta de aprobación, la redacción de secretos y los escáneres son heurísticas, no fronteras.
  - Dentro de un adaptador, "all callers are equally trusted".
  - "Profiles are not tenants": aislar usuarios exige usuarios del sistema operativo o contenedores distintos.
  - La inyección de prompts por sí sola no cuenta como vulnerabilidad. No hay programa de recompensas.
- **Aprobaciones** (https://hermesagent.com/docs/user-guide/security):
  - `approvals.mode` por defecto `smart`: un modelo auxiliar puntúa el riesgo de cada comando. También `manual` y `off`.
  - Se basa en **patrones de comandos peligrosos**, no en permisos por herramienta y rol.
  - En backends de contenedor las comprobaciones **se saltan**.
  - `/yolo` desactiva los avisos, salvo una lista dura (por ejemplo `rm -rf /`). Desde v1.0.0 solo un administrador puede activarlo y solo en chat privado.
  - Por defecto `approvers: ["*"]`: cualquier miembro admitido del chat puede aprobar.
- **Acceso por mensajería:** se deniega por defecto. Listas de permitidos por plataforma y emparejamiento por código (8 caracteres, 1 h, bloqueo tras 5 fallos).
- **Otras capas:** lista de rutas protegidas contra escritura, entorno filtrado para servidores MCP, escaneo de archivos de contexto, protección SSRF y lista de webs bloqueadas.
- **Incidentes y fallos conocidos:**
  - GHSA-8hwc-9vw4-p6q9 / CVE-2026-144411 (alto, 2 dic 2026): **cualquier usuario permitido del chat podía ejecutar comandos en el servidor con `/goal gate add`**. Fuente primaria: https://github.com/NousResearch/hermes-agent/security/advisories
  - Otros dos avisos publicados: fijar variables de entorno arbitrarias (alto, 19 nov) y salto de la puerta de activación de plugins (moderado, 7 dic). Misma fuente.
  - Por agregadores, sin comprobar en fuente primaria: CVE-2026-140425 (robo de token de sesión entre orígenes), CVE-2026-53869 (DNS rebinding), CVE-2026-9366 (inyección en el escáner de contexto) y CVE-2026-82021 (catálogo MCP sin fijar versiones).
  - Auditoría del 11 abr 2026 sobre v0.8.0: 4 hallazgos críticos y 9 altos en la configuración por defecto (según Wikipedia; no vi el informe original).
  - No encontré un incidente confirmado de skills maliciosas en el catálogo de Hermes. Los documentados son del ClawHub de OpenClaw. La supuesta afectación por la librería LiteLLM troyanizada (24 mar 2026) solo aparece en un blog.
- **¿Sirve para un equipo?**
  - Técnicamente varias personas pueden escribirle a un bot, con sesión por usuario (https://hermesagent.com/docs/guides/team-telegram-assistant).
  - Pero comparten memoria, skills, credenciales y sistema de archivos, y todos tienen el mismo nivel de confianza.
  - Un evaluador reportó contexto privado filtrado a un chat de grupo (fuente secundaria, sin verificar).
  - "Managed Scope" permite a TI fijar configuración, pero la propia doc lo llama "management-convenience boundary", no un aislamiento (https://hermesagent.com/docs/user-guide/managed-scope).
  - Razorpay lo resolvió dando **una instancia aislada por empleado** (220+), según el titular en la página oficial de casos; el artículo original dio 403.
  - "Hermes for Businesses" (SSO, auditoría, topes por persona) está anunciado; las fuentes discrepan sobre qué existe ya y no hay precio.

### 7. Coste y casos de uso

- **Software:** gratis (MIT).
- **Servidor:** VPS de 4 a 25 $/mes; hay quien usa un Dell OptiPlex de 175 $.
- **Modelo:** estimación de 2 a 60 $/mes o más. Total autoalojado: de 6 a más de 85 $/mes. Fuente: https://hostinger.com/tutorials/hermes-agent-cost (proveedor con interés comercial).
- **Nous Portal:** Free; Plus 20 $ (22 $ de crédito); Super 100 $; Ultra 200 $. Misma fuente.
- **Hermes Cloud:** Standard 0,56 $/día y Pro 1,09 $/día, más inferencia. Fuente: blog de un competidor (https://www.betterclaw.io/blog/hermes-cloud-vs-betterclaw), sin verificar en Nous.
- **Sobrecarga de tokens (sin verificar):** de 6 a 8k por petición en CLI y de 15 a 20k por el gateway de mensajería. La v1.0.0 dice recortar unos 2.600 tokens por petición.
- **Control de gasto:** no encontré presupuesto por agente ni por usuario en el producto abierto. Solo `spend_limit` por servidor MCP y un `/usage` aproximado.
- **Casos publicados** (https://hermesagent.com/docs/user-stories, unos 440; leí la primera mitad):
  - Negocios pequeños: presupuestos, facturas y CRM de una empresa de drenajes por Telegram; notas de voz de jardinería convertidas en partes y correos; correos B2B convertidos en borradores de pedido de Shopify.
  - Agencias: una agencia web suiza redacta facturas que un humano revisa y envía; un equipo de agencia de anuncios hace auditorías de gasto en Slack; operaciones de medios de pago; prospección y revisiones SEO semanales.
  - Control en local: sistema de seguridad doméstica, monitor de cortafuegos en modelo local, Home Assistant.
  - Empresa: soporte de TI (80 % del trabajo de un departamento de una persona), revisión de código y triaje.
  - Ejemplo detallado: Halfbit Studio (3 personas) usa un solo agente con 5 skills de negocio y resultados a YouTrack. El agente no envía correos a clientes y da "recomendaciones a veces genéricas". Fuente: https://halfbitstudio.com/en/how-we-run-our-company-with-hermes-agent/
- **Nate Gentile:** **no encontré nada.** Seis búsquedas (nombre con Hermes, Outline, agente, YouTube y X) no devolvieron ningún vídeo ni publicación suya sobre Hermes u Outline. Los resultados apuntan a **Nate Herk** (@nateherk), que sí tiene "Hermes Agent: Zero to Personal AI Assistant (1 Hour Course)" y el artículo "From Zero to Ultimate Hermes Agent Army" (10 may 2026, https://x.com/nateherk/article/2053308681299616125). De Nate Gentile solo aparecen sus cursos de IA con Mastermind y unas clases con ASUS sobre agentes locales. Puede existir el vídeo y no estar indexado: hace falta el enlace.

### 8. Comparación honesta con el sistema propio

**Lo que Hermes tiene y un sistema propio como el descrito probablemente no:**
- El agente escribe y parchea sus propias skills, con Curator, libro de cambios y vuelta atrás.
- `/goal` con juez, contratos de finalización y puertas de calidad verificables por comando.
- Más de 25 canales, voz, navegador con relleno de credenciales sin que el modelo las vea, y ejecución de comandos en sandbox intercambiable.
- Cliente MCP completo y un ecosistema de casi 3.000 plugins.
- Kanban duradero entre agentes, con reintentos y códigos de salida.
- Cron con trabajos sin IA y comprobación previa de configuración antes de gastar tokens.
- Cambio de modelo o proveedor con una orden, modelos locales y proveedores de respaldo.
- Búsqueda en todo el historial por texto en milisegundos y sin coste.

**Lo que no hace bien o no está pensado para hacer:**
- **Multiusuario real:** es de un solo inquilino por diseño. No hay roles por persona ni permisos por herramienta y rol.
- **Auditoría:** no encontré una página de registro de auditoría ni de presupuestos; hay hooks y telemetría para montarlo uno mismo.
- **Datos de clientes:** memoria en archivos planos de 2.200 caracteres y SQLite local. No hay separación por cliente salvo crear un perfil o instancia por cliente.
- **Base de conocimiento con embeddings:** no la trae. Es FTS5, o un proveedor externo, o la skill `qmd`.
- **Exámenes de prompts:** no hay equivalente; solo generación de trayectorias por lotes.
- **Estabilidad:** ritmo altísimo, cambios incompatibles frecuentes, tres avisos de seguridad en tres semanas y una v1.0 publicada con pruebas exentas.
- **Aprobación humana:** va por patrón de comando, no por acción de negocio (enviar un correo a un cliente, cambiar una puja).

**Recomendación (juicio mío a partir de lo anterior):**
- **No adoptarlo como núcleo** ni conectarlo a datos de clientes: su modelo de confianza choca con equipo, permisos y auditoría.
- **Copiar ideas:** juez más puertas de calidad para tareas largas; mantenimiento de skills con archivado y libro de cambios; trabajos programados sin IA; la instantánea congelada de memoria para aprovechar la caché de prompt; la estructura `index.md` + `log.md` + `raw/` para conocimiento legible por varios agentes.
- **Si se quiere una wiki de equipo legible por agentes:** Outline con su MCP oficial encaja mejor que Obsidian, que es personal y basado en archivos. Exponer la base de conocimiento propia por MCP daría el mismo efecto de "conocimiento compartido" con Claude Code o Cursor.
- **Uso razonable de Hermes:** como asistente personal del dueño en una máquina aislada, sin credenciales de clientes.

### Tabla resumen

| Aspecto | Hermes Agent | Fuente |
|---|---|---|
| Autor y licencia | Nous Research, MIT | github.com/NousResearch/hermes-agent |
| Versión | v1.0.0 "Olympus", 8 dic 2026 | /releases |
| Comunidad | 269,7k estrellas, 61,6k forks, unos 2.300 contribuidores en la última versión | GitHub |
| Dónde corre | Local, VPS, Docker oficial, Hermes Cloud | docs/user-guide/docker |
| Modelos | Claude (API; Max con créditos extra), OpenAI, locales, OpenRouter, Nous Portal; mínimo 64k de contexto | docs/integrations/providers |
| Canales | Más de 25 (Telegram, WhatsApp, Slack, correo…) | docs/llms.txt |
| MCP | Cliente completo; servidor mediante el plugin `mcp-serve` | docs/user-guide/features/mcp |
| Memoria | MEMORY.md (2.200 car.) y USER.md (1.375 car.), más FTS5 sobre SQLite; sin embeddings | docs/user-guide/features/memory |
| Skills y Curator | Las crea el agente; archivado a 14 y 30 días; consolidación con IA opcional | docs/…/skills, /curator |
| Kanban | SQLite, despachador cada 60 s, un proceso por tarea | docs/…/kanban |
| /goal | Juez por turno, 20 turnos, puertas por comando | docs/…/goals |
| Obsidian | Skill de archivos incluida, plugin oficial de Obsidian (solo skills, 25 nov) y `llm-wiki` opcional; no es memoria nativa | ver sección 5 |
| Outline | Sin integración propia; Outline tiene MCP oficial (HTTP, OAuth o clave) | docs.getoutline.com |
| Multiusuario | "Single-tenant personal agent"; los perfiles no son inquilinos | SECURITY.md |
| Seguridad | 3 avisos entre el 19 nov y el 7 dic, uno de ejecución de comandos por cualquier usuario del chat | /security/advisories |
| Coste | 0 $ de software; de 6 a más de 85 $/mes autoalojado (estimación de un proveedor) | hostinger.com/tutorials/hermes-agent-cost |
| Presupuesto por agente y auditoría | No encontrados en el producto abierto | docs/llms.txt |

### Lo que no pude verificar

1. **Nate Gentile y su uso de Hermes y Outline:** sin resultados; posible confusión con Nate Herk, o vídeo no indexado.
2. **Que la "última versión" traiga una integración nueva con Obsidian:** en las notas de v1.0.0 solo consta Obsidian como proveedor "Verified". No leí las notas de v0.22.x ni de v0.23.0 a v0.23.4 en la fuente oficial.
3. Los nombres de modelos nuevos que cita el resumen de la v1.0.0 (Gemini 4, GPT-6.2, "Claude Mythos 5.2") no los contrasté.
4. Los CVE tomados de agregadores (rangos de versiones y puntuaciones) y la auditoría de abril sobre v0.8.0.
5. Precios de Hermes Cloud y estado real de "Hermes for Businesses".
6. Sobrecarga de tokens por petición y costes mensuales reales de usuarios; no encontré facturas reales en foros.
7. El caso Razorpay (403) y el artículo crítico de bednars.me (402): no leídos.
8. Porcentajes de quejas en Reddit: vienen de un competidor (kilo.ai) y de páginas de agregación.
9. Que Outline por MCP funcione en Hermes sin ajustes, y qué plan de Outline lo incluye.
10. La segunda mitad de los casos de uso (unos 390) y el catálogo completo de plugins, por si hay alguno de Notion u Outline.
11. Lista exacta de herramientas del MCP de Outline y contenido del plugin `mcp-serve`.
12. Número total de versiones publicadas y de contribuidores históricos; GitHub no lo mostró.

---

## Anexo B. Conocimiento común para varios agentes (informe completo)

## Conocimiento común de empresa compartido por varios agentes de IA

Investigación del 9 dic 2026, con fuentes primarias siempre que existían. Lo que no pude confirmar en fuente primaria va marcado **[NV]** y repetido en la lista final.

### Conclusión

Para una agencia de unas 10 personas que ya tiene base de conocimiento propia en PostgreSQL (embeddings, fichas de cliente, permisos por rol), la opción más sólida es **(a) exponer la base propia por MCP**, primero en solo lectura y con la escritura de agentes pasando por una cola de propuestas revisada por un humano.

- **Obsidian** sirve como memoria de una persona con sus agentes, pero su vault compartido no tiene permisos finos, así que no vale para datos de clientes.
- **Outline** es la mejor wiki "lista para agentes" si algún día se quiere una fuera de la herramienta: MCP oficial integrado y permisos por colección. Hoy duplicaría lo que ya existe.
- **Migrar (c)** perdería la integración con fichas, embeddings y permisos, sin ganancia clara.

---

### 1. Obsidian como memoria de agentes

**Qué es:** una carpeta de archivos Markdown locales. Los agentes pueden leerla por tres vías.

**Vías de acceso**

- **Archivos directos.** Claude Code o Codex abren la carpeta sin servidor alguno. Es el patrón "LLM Wiki" de Karpathy: "The wiki is just a git repo of markdown files", con Obsidian como visor. Fuente: https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f
- **Plugin comunitario Local REST API** (coddingtonbear, 3,3k estrellas).
  - HTTPS con certificado local y clave de API; puertos 27124 (HTTPS) y 27123 (HTTP).
  - Su README dice que incluye un **servidor MCP integrado en `/mcp/`** (Streamable HTTP, unas 20 herramientas: `vault_read`, `vault_write`, `vault_patch`, `search_simple`…).
  - Corre dentro de Obsidian, así que la app debe estar abierta.
  - Fuente: https://github.com/coddingtonbear/obsidian-local-rest-api
- **mcp-obsidian** (MarkusPfundstein, comunitario, Python).
  - 7 herramientas: listar, leer, buscar, `patch_content`, `append_content`, `delete_file`.
  - Necesita el plugin anterior y `OBSIDIAN_API_KEY`; host por defecto 127.0.0.1, pensado para uso local y un vault por configuración.
  - Fuente: https://raw.githubusercontent.com/MarkusPfundstein/mcp-obsidian/main/README.md
- **Otros servidores comunitarios** (cyanheads, variantes por sistema de archivos que no necesitan Obsidian abierto): https://www.morphllm.com/obsidian-mcp-server **[NV]** su mantenimiento.

**Lo oficial de Obsidian**

- No encontré un servidor MCP oficial de Obsidian **[NV]** (ausencia no demostrada).
- **Obsidian CLI** (instalador 1.12+): "requires the Obsidian app to be running". Fuente: https://obsidian.md/help/cli
- **Obsidian Headless** (beta abierta, `npm install -g obsidian-headless`): sincroniza un vault sin la app, "Useful for CI pipelines, agents, and automated workflows". Requiere suscripción a Sync. Fuente: https://obsidian.md/help/sync/headless
- **obsidian-skills** (organización `obsidianmd`): skills para Claude Code, Codex y OpenCode (markdown de Obsidian, bases, canvas, CLI, headless). Fuente: https://raw.githubusercontent.com/kepano/obsidian-skills/HEAD/README.md

**Sincronización para equipos**

| Dato | Valor | Fuente |
|---|---|---|
| Sync Standard | 4 $/usuario/mes anual (5 $ mensual); 1 vault, 1 GB, archivos de 5 MB, historial de 1 mes | https://obsidian.md/sync |
| Sync Plus | 8 $/usuario/mes anual (10 $ mensual); 10 vaults, 10 GB, 200 MB, historial de 12 meses | https://obsidian.md/sync |
| Licencia comercial | 50 $/usuario/año (listada en precios; si es obligatoria, **[NV]**) | https://obsidian.md/pricing |
| Colaboradores por vault compartido | máximo 20; todos necesitan suscripción a Sync | https://obsidian.md/help/sync/collaborate |

- Con Git, el historial y la revisión salen gratis (lo recomienda Karpathy), pero los conflictos de fusión entre humanos y agentes no los resuelve nadie por ti. El artículo de practicante consultado tampoco lo explica: https://sphelps.substack.com/p/a-shared-memory-for-claude-code

**Límites para multiusuario y permisos** (lo decisivo)

- "Fine-grained permissions are not supported yet": todos los colaboradores tienen los mismos permisos que el dueño, salvo invitar.
- "Obsidian does not yet support collaborative live editing on the same file"; las ediciones simultáneas se fusionan al sincronizar.
- Fuente de ambos: https://obsidian.md/help/sync/collaborate
- Consecuencia (deducción mía): no hay forma nativa de que un agente o una persona vea solo "sus" clientes. Quien tiene el vault lo tiene entero, y la clave del plugin REST da lectura, escritura y borrado de todo ("Read, write, or delete any file in your vault").

**Patrón "vault compartido" con CLAUDE.md / AGENTS.md**

- **Claude Code:**
  - `CLAUDE.md` importa archivos con `@ruta` (relativa o absoluta, hasta 4 saltos). Las importaciones externas al proyecto piden aprobación una vez.
  - `--add-dir` da acceso a otra carpeta; su `CLAUDE.md` solo se carga con `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`.
  - Recomendación de tamaño: menos de 200 líneas por `CLAUDE.md`.
  - Fuente: https://code.claude.com/docs/en/memory
- **AGENTS.md:** formato abierto custodiado por la Agentic AI Foundation (Linux Foundation). Lo leen Codex, Cursor, Gemini CLI, Copilot y otros; gana el archivo más cercano. Fuente: https://agents.md/
- Claude Code lee `AGENTS.md` directamente desde la v2.1.277 si no hay `CLAUDE.md`; si hay ambos, hay que importarlo o cambiar el ajuste. Fuente: https://code.claude.com/docs/en/memory
- **Receta de Karpathy:** el archivo de esquema (`CLAUDE.md`/`AGENTS.md`) en la raíz del vault define estructura y flujos; `index.md` es el catálogo que el agente lee primero; `log.md` es un registro solo-añadir. Funciona "surprisingly well at moderate scale (~100 sources, ~hundreds of pages)"; por encima hace falta búsqueda de verdad.

### 2. Outline (getoutline.com)

**API**

- Estilo RPC: todo es `POST https://app.getoutline.com/api/:method`, con documentos en Markdown.
- Autenticación por clave de API (Bearer) u OAuth 2.0.
- Ámbitos (scopes) globales (`read`, `write`), por espacio de nombres (`documents:read`) o por método (`documents.info`, `documents.*`).
- Límite de peticiones sin cifras publicadas: responde 429 con `Retry-After`, más estricto en escrituras.
- Revisiones: instantáneas por documento, con restauración. Webhooks solo para administradores.
- Fuente: https://www.getoutline.com/developers

**Servidor MCP oficial**

- Lanzado el 18 feb 2026: "Each Outline workspace now comes with an MCP server built-in". Fuente: https://www.getoutline.com/changelog/mcp
- Endpoint `https://<subdominio>.getoutline.com/mcp`, solo Streamable HTTP.
- OAuth por defecto, o clave de API como Bearer (útil para agentes sin navegador).
- Un administrador lo activa o desactiva en Settings → Workspace → AI.
- Permite "search, read, create, and edit documents".
- Alta en Claude Code: `claude mcp add --transport http outline <endpoint>`; en Codex: `codex mcp add outline --url ...`.
- Para autoalojado, la guía dice: "replace the URL with your own installation domain and append with /mcp".
- Fuente: https://docs.getoutline.com/s/guide/doc/mcp-6j9jtENNKL
- **[NV]** La tabla de ediciones autoalojadas en la página de precios no lista el MCP, así que no está confirmado que la edición Community gratuita lo incluya.
- Los servidores comunitarios (mcp-outline de Vortiago, outline-mcp-server de mmmeff) remiten ya al oficial. Fuentes: https://pypi.org/project/mcp-outline , https://github.com/mmmeff/outline-mcp-server

**Permisos por colección**

- Niveles: View, View + Edit, Admin.
- "Acceso por defecto" para los miembros no añadidos; sin acceso por defecto, la colección es privada.
- Grupos y usuarios individuales; si coinciden, gana el permiso mayor.
- Fuente: https://docs.getoutline.com/s/guide/doc/collections-l9o3LD22sV
- Encaje con agentes (deducción mía, apoyada en lo anterior): un usuario de servicio por agente, con clave de API de ámbito limitado y acceso solo a ciertas colecciones, da "este agente lee todo lo interno pero solo escribe en Borradores-IA".

**Búsqueda**

- `documents.search` es búsqueda de texto. Las "AI answers" solo existen en el plan Business y, en autoalojado, con OpenAI. Fuente: https://www.getoutline.com/pricing
- **[NV]** No confirmé si hay búsqueda semántica fuera de esa función.

**Coste** (https://www.getoutline.com/pricing)

| Opción | Precio | Para 10 personas |
|---|---|---|
| Nube Standard | 3 $/usuario/mes (30 $/año); incluye API, MCP, SSO, grupos y permisos | unos 30 $/mes |
| Nube Business | 4 $/usuario/mes (40 $/año); añade respuestas IA, registro de auditoría | unos 40 $/mes |
| Autoalojado Community | 0 $, sin soporte, sin invitados | servidor propio |
| Autoalojado Business | 4 $/usuario/mes anual, mínimo 10 usuarios | unos 40 $/mes + servidor |
| Autoalojado Enterprise | 5 $/usuario/mes, mínimo 100 usuarios | no aplica |

- 5 invitados gratis por miembro de pago en la nube.
- Licencia BSL 1.1: se puede usar salvo para ofrecer un "Document Service"; pasa a Apache 2.0 el 2030-11-15. Fuente: https://raw.githubusercontent.com/outline/outline/main/LICENSE
- Requisitos de autoalojado, solo por fuentes secundarias **[NV]**: PostgreSQL 14+, Redis, almacenamiento local o S3 y un proveedor de identidad externo obligatorio. La documentación oficial solo confirma que "requires dev-ops experience". Fuentes: https://railway.com/deploy/outline-wiki.md , https://docs.getoutline.com/s/hosting/doc/hosting-outline-nipGaCRBDu

**Idoneidad para agentes que escriben:** alta. Tiene MCP oficial, Markdown, historial de revisiones y permisos por colección. Sus puntos débiles: es otro sistema que mantener, y su búsqueda no usa vuestros embeddings.

### 3. Alternativas

**Wikis**

- **Notion (MCP oficial alojado).**
  - Endpoint `https://mcp.notion.com/mcp`; el antiguo SSE se retira el 23 feb 2027.
  - OAuth por usuario: el agente ve lo que ve esa persona.
  - Para agentes sin navegador hacen falta "MCP tokens", solo en Business/Enterprise y creados por el dueño del espacio.
  - Fuente: https://developers.notion.com/guides/mcp/get-started-with-mcp.md
  - Precios mostrados: Plus 9,50 €/puesto/mes, Business 19,50 €/puesto/mes. Fuente: https://www.notion.com/pricing
  - Para 10 personas con agentes autónomos: unos 195 €/mes. Sin autoalojado.
- **Docmost.** MCP oficial integrado (`/mcp`), pero requiere licencia Business o Enterprise; la página alemana dice solo Enterprise, discrepancia **[NV]**. Fuente: https://docmost.com/docs/user-guide/mcp . Hay un servidor comunitario para la edición gratuita: https://github.com/wisflux/docmost-local-mcp
- **BookStack.** Sin MCP oficial encontrado **[NV]**; varios comunitarios sobre su API. Fuentes: https://github.com/pnocera/bookstack-mcp-server , https://github.com/ttpears/bookstack-mcp/wiki
- **Wiki.js.** Solo comunitarios (GraphQL). ni-c/wikijs-mcp aporta `WIKIJS_ALLOWED_PATHS` para limitar la escritura y evita pisar ediciones ajenas. Fuente: https://raw.githubusercontent.com/ni-c/wikijs-mcp/HEAD/README.md

**Memorias específicas para agentes**

- **Basic Memory** (AGPL-3.0).
  - Markdown como fuente de verdad, índice SQLite o Postgres, compatible con Obsidian sin configuración.
  - Herramientas MCP `bm_*`; modo solo lectura con `BASIC_MEMORY_READ_ONLY=true`.
  - Nube: 19 $/mes (2 miembros), Pro 99 $/mes (10 miembros, claves de ámbito limitado, proyectos solo por invitación), Business 249 $/mes (25 miembros, auditoría).
  - Fuente: https://raw.githubusercontent.com/basicmachines-co/basic-memory/main/README.md
- **Claude memory tool** (API, estable).
  - Es del lado del cliente: Claude pide operaciones de archivo sobre `/memories` y tu aplicación las ejecuta sobre el almacenamiento que quieras, también una base de datos.
  - Obliga a validar rutas contra el salto de directorio.
  - Fuente: https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
- **Managed Agents memory stores** (beta).
  - Almacenes montados en `/mnt/memory/`, hasta 8 por sesión, en `read_only` o `read_write`.
  - Cada cambio crea una versión inmutable; las versiones se retienen 30 días.
  - Límites: 100 kB por memoria y 10.000 memorias por almacén.
  - Patrón recomendado: un almacén de referencia solo lectura compartido por muchas sesiones.
  - Solo sirve a agentes de Managed Agents, no a Codex ni a Hermes.
  - Fuente: https://platform.claude.com/docs/en/managed-agents/memory
- **Letta.** Bloques de memoria compartidos entre varios agentes; lo que uno escribe lo ven los demás al momento. Fuente: https://docs.letta.com/guides/agents/multi-agent-shared-memory (dato de resumen de búsqueda, página no abierta **[NV]**).
- **Zep / Graphiti.** Grafo de conocimiento temporal que invalida hechos antiguos al contradecirse; su servidor MCP está marcado como experimental y necesita Neo4j o FalkorDB. Fuente: https://github.com/getzep/graphiti (resumen de búsqueda **[NV]**).
- **Mem0.** Precios en cambio durante 2026 y OpenMemory supuestamente retirado en mayo de 2026; todo por fuentes secundarias **[NV]**. Fuente: https://www.activepieces.com/blog/mem0-pricing-plans-limits-and-what-you-pay-2026.md
- **Hermes Agent.**
  - Memoria propia mínima: `MEMORY.md` de 2.200 caracteres y `USER.md` de 1.375, en `~/.hermes/memories/`.
  - Escanea las entradas contra inyección; tiene `write_approval` opcional.
  - Admite proveedores externos (Honcho, Mem0, Supermemory…).
  - Fuente: https://hermesagent.com/docs/user-guide/features/memory
  - Por tanto necesita una fuente externa para el conocimiento de empresa. Su documentación lista MCP como cliente (https://hermes-agent.nousresearch.com/docs , página de MCP no abierta **[NV]**).

### 4. Riesgos conocidos

- **Envenenamiento de memoria** (OWASP ASI06, Top 10 de aplicaciones agénticas 2026). Contenido malicioso guardado en memoria o RAG persiste entre sesiones y se propaga entre agentes. Fuente: https://genai.owasp.org/agentic-applications-2026/asi06-memory-context-poisoning/
- **Advertencia de Anthropic para almacenes en lectura-escritura:** "If the agent processes untrusted input (user-supplied prompts, fetched web content, or third-party tool output), a successful prompt injection could write malicious content into the store. Later sessions then read that content as trusted memory." Fuente: https://platform.claude.com/docs/en/managed-agents/memory
  - Aplicado a vuestro caso: un correo de cliente procesado por un agente con escritura en la wiki es exactamente ese escenario.
- **"Trifecta letal"** (Simon Willison): datos privados + contenido no fiable + capacidad de comunicar hacia fuera. Un agente que lee la wiki con datos de clientes, procesa correos y puede enviar mensajes reúne los tres. Fuente: https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/
- **Servidores MCP:** "Verify you trust each server before connecting it. Servers that fetch external content can expose you to prompt injection risk." Fuente: https://code.claude.com/docs/en/mcp
- **Conocimiento obsoleto o contradictorio.**
  - Karpathy propone un "lint" periódico (contradicciones, afirmaciones caducadas, páginas huérfanas).
  - El practicante del vault compartido afirma que la auditoría es imprescindible a partir de unas 20 notas. Fuente: https://sphelps.substack.com/p/a-shared-memory-for-claude-code
  - Un testimonio de LinkedIn (anecdótico **[NV]**) cuenta que varios agentes escribiendo a la vez dejaron la base obsoleta y con conflictos.
- **Datos sensibles expuestos a todos los agentes.** Obsidian no segmenta (sin permisos finos). OWASP pide "Memory segmentation" y mínimo privilegio. Outline y Notion segmentan por colección o espacio.
- **Autoalimentación.** OWASP: "Prevent automatic re-ingestion of an agent's own generated outputs into trusted memory".
- **Versiones y vuelta atrás.** Git en Obsidian, revisiones en Outline, versiones inmutables de 30 días en memory stores. OWASP pide "snapshots/rollback and version control".
- **Quién cura.** Ninguna herramienta lo resuelve; es un proceso. Sin un responsable humano, las fuentes describen degradación.

### 5. Patrones recomendados por quien ya lo hace

- **Tres capas** (Karpathy): fuentes crudas inmutables ("the LLM reads from them but never modifies them"), wiki que el agente escribe y mantiene, y esquema (`CLAUDE.md`/`AGENTS.md`) con convenciones y flujos. Más `index.md` (catálogo con una línea por página) y `log.md` (solo-añadir, con prefijos coherentes).
- **Reparto humano / agente.**
  - Karpathy: el humano elige fuentes y pregunta; el agente resume, enlaza y archiva.
  - Practicante (sphelps): los humanos escriben las notas de dominio (reglas de negocio, motivos de diseño) y el agente las de lo que descubre.
- **Auditor que no edita.** "The auditor never edits other notes": los hallazgos van a la nota diaria con gravedad, y "The human reviews and decides what to act on".
- **Contenido externo solo con confirmación.** La sincronización externa escribe solo tras confirmación humana y lleva etiqueta de origen y URL (sphelps).
- **Procedencia y confianza** (OWASP):
  - atribución de fuente obligatoria;
  - escanear cada escritura antes de confirmarla;
  - caducar la memoria no verificada;
  - dos factores para la memoria de alto impacto ("provenance score plus human-verified tag").
- **Referencia en solo lectura, compartida.** Anthropic: un almacén de referencia solo lectura para muchas sesiones, separado del de trabajo de cada agente.
- **Recuperación bajo demanda.** Guardar identificadores ligeros y cargar el contenido con herramientas cuando hace falta, no volcar la wiki en el prompt. Fuente: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- **Aprobación de escrituras.** Hermes trae `write_approval` y cola `/memory pending`; Basic Memory anuncia agentes "with every change reviewed by you" (https://docs.basicmemory.com/).
- **Estructura de carpetas: no hay consenso.** Karpathy usa `raw/` + wiki + índice; sphelps usa un vault plano con etiquetas jerárquicas (`#project/x`) y notas diarias. Sobre metadatos concretos de procedencia o caducidad no encontré guía con autoridad, solo opinión de practicantes.

### 6. Encaje con la base de conocimiento propia en PostgreSQL

#### (a) Exponer la base propia por MCP

**Pros**
- Una sola fuente de verdad; no hay sincronización ni dos copias que diverjan.
- Reutiliza embeddings, fichas de cliente y permisos por rol que ya existen.
- Cualquier cliente MCP la lee: Claude Code (`claude mcp add --transport http … --header "Authorization: Bearer …"`, o `.mcp.json` de proyecto compartido por git; https://code.claude.com/docs/en/mcp), Codex, Cursor y Hermes.
- Las medidas de OWASP se construyen a medida: un token por agente con ámbito (qué clientes, lectura o escritura), procedencia por entrada, cola de propuestas.
- El mismo almacén puede respaldar la memory tool de Claude para los agentes propios, porque es del lado del cliente.

**Contras**
- Hay que construir y mantener el servidor MCP: un endpoint nuevo con autenticación, límites y registro. Es superficie de seguridad nueva.
- No trae editor de wiki ni vista de grafo; la interfaz humana sigue siendo la de la herramienta.
- La calidad de búsqueda depende de vosotros.

#### (b) Sincronizar con Outline u Obsidian

**Pros**
- Editor cómodo para humanos y MCP oficial ya hecho (Outline).
- Los archivos Markdown resultan cómodos para los agentes de código.
- Una exportación de solo lectura en un sentido (base → Markdown en un repo) es barata y da a Claude Code lectura sin red.

**Contras**
- La sincronización en dos sentidos es el origen clásico de contradicciones: conflictos, dos modelos de permisos que mapear, embeddings desfasados.
- En Obsidian, los datos de clientes quedarían en una carpeta sin permisos finos.
- Coste: Outline unos 30-40 $/mes en nube para 10 personas, o un servicio autoalojado más (Postgres, Redis, proveedor de identidad **[NV]**).
- Si se hace, que sea en un solo sentido y con un único lado autoritativo.

#### (c) Migrar a Outline u Obsidian como fuente de verdad

**Pros**
- Menos código propio que mantener.
- Outline da permisos por colección, revisiones y MCP sin desarrollo.

**Contras**
- Se pierde la unión nativa con fichas de cliente, embeddings propios y permisos por rol; habría que reconstruirla por API o webhooks.
- La búsqueda de Outline es de texto; las respuestas IA son de pago y con OpenAI.
- Obsidian queda descartado como fuente de verdad multiusuario: sin permisos finos, tope de 20 colaboradores y sin edición simultánea.
- Dependencia de un tercero (BSL en Outline; cierre en Notion).
- Migrar datos reales es lo más caro de deshacer de las tres opciones.

#### Recomendación razonada

Opción (a) en dos pasos:

1. Servidor MCP de solo lectura sobre la base existente, con un token por agente y filtrado por permisos.
2. Escritura de agentes solo como "propuesta" con procedencia (quién, cuándo, fuente), que un humano aprueba.

Lo que venga de contenido externo, como correos de clientes, no debería entrar nunca directo al conocimiento de confianza. Si los programadores quieren contexto sin red en Claude Code, se puede añadir una exportación en un sentido a Markdown, que es la variante mínima de (b). Esta recomendación es criterio mío a partir de las fuentes, no una afirmación de ninguna de ellas.

### Tabla comparativa final

| | Obsidian (vault compartido) | Outline | Notion | Base propia por MCP | Basic Memory |
|---|---|---|---|---|---|
| MCP | Comunitario (plugin Local REST API con `/mcp/`, mcp-obsidian); oficial no hallado [NV] | Oficial integrado (feb 2026), OAuth o clave | Oficial alojado, OAuth; tokens para bots solo en Business+ | A construir | Oficial (es su núcleo) |
| Permisos | Ninguno fino; todos igual que el dueño | Por colección (View / Edit / Admin), grupos, ámbitos de API | Por espacio o página, según el usuario OAuth | Los vuestros (rol, cliente, agente) | Solo lectura global; claves de ámbito e invitación en Pro |
| Multiusuario | Máx. 20, sin edición simultánea | Sí, colaboración en tiempo real | Sí | Sí (ya existe) | Equipos solo en la nube |
| Búsqueda | Texto; semántica con extras | Texto; respuestas IA en Business | Texto + IA (según plan) | Embeddings propios | Texto + semántica opcional |
| Versiones | Sync (1-12 meses) o Git | Revisiones con restauración | Historial según plan [NV] | Lo que construyáis | Git o instantáneas en la nube |
| Coste, 10 personas | 40-50 $/mes de Sync (+ licencia comercial [NV]); 0 con Git | 30-40 $/mes nube; 0 $ Community + servidor | unos 95 €/mes Plus; unos 195 €/mes Business | Desarrollo y mantenimiento | 99 $/mes Pro; 0 en local |
| Autoalojable | Sí (archivos) | Sí (BSL 1.1) | No | Sí (ya lo está) | Sí (AGPL) |
| Agentes que escriben | Fácil, pero sin control de quién ni dónde | Bueno: colección de borradores + revisiones | Bueno, caro para bots | El mejor control, a medida | Bueno; pensado para ello |
| Datos de clientes | Mal: todo o nada | Aceptable con colecciones privadas | Aceptable; datos en un tercero | Bien: no salen del sistema | En la nube, en un tercero; auditoría solo en Business |
| Riesgo principal | Fuga y desorden | Segundo sistema que diverge | Coste y dependencia | Superficie nueva que asegurar | Otra copia más del conocimiento |

### Lista de "no verificado"

1. Que la edición **Community autoalojada de Outline** incluya el servidor MCP. La guía dice que basta añadir `/mcp` al dominio propio, pero la tabla de ediciones autoalojadas no lo lista.
2. **Requisitos de autoalojar Outline** (PostgreSQL 14+, versión de Redis, proveedor de identidad obligatorio): solo fuentes secundarias, que además discrepan en Redis.
3. **Cifras de límite de peticiones** de la API de Outline y de Notion MCP: no publicadas en las páginas consultadas.
4. Si Outline tiene **búsqueda semántica** fuera de las "AI answers".
5. Que **no exista MCP oficial de Obsidian** ni de **BookStack** o **Wiki.js**: no encontré ninguno, pero la ausencia no queda demostrada.
6. Si la **licencia comercial de Obsidian** (50 $/usuario/año) es obligatoria para una empresa.
7. Versión en que el plugin Local REST API añadió el MCP integrado, y el estado de mantenimiento de los servidores comunitarios (Obsidian, BookStack, Wiki.js, Docmost).
8. **Docmost**: si el MCP requiere Business o solo Enterprise; sus páginas en inglés y alemán discrepan.
9. **Mem0** (precios actuales, retirada de OpenMemory), **Letta** y **Zep/Graphiti**: solo resúmenes de búsqueda o fuentes secundarias.
10. **Hermes Agent como cliente MCP**: aparece en el índice de su documentación, pero no abrí la página. Sí verifiqué en fuente primaria sus límites de memoria.
11. **Precios de Notion** en euros tal como los mostró la página (sin desglose mensual/anual) y su historial de versiones por plan.
12. Testimonios de practicantes (LinkedIn, Medium, el Substack de sphelps): opinión sin mediciones. El propio Substack no reporta fallos ni cifras.
13. Página de precios y equipos de Basic Memory: los datos salen de su README; la documentación no los detallaba.
14. Los costes "para 10 personas" son multiplicaciones mías sobre precios de lista, sin impuestos ni descuentos.

No se creó ni modificó ningún archivo del repositorio.
