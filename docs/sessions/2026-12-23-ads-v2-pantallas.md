# Google Ads v2: las 19 pantallas

**Fecha:** 2026-12-23
**Rama:** `codex/ads-v2`
**Commit:** bd2a6ab7

## Qué se construyó

- **Pantallas de la agencia:** Mi día, Cambios por revisar, Todas las cuentas, Búsquedas, Medición, Practicar, Equipo y Alta.
- **Pantallas de una cuenta:** Resumen, Qué hacer, Por qué cambia, Campañas, Búsquedas, Mes y presupuesto, Informe, Revisión y Objetivo. Más la tarea abierta y el aviso de cuenta sin tipo.
- **Un solo modelo de tarea** (`lib/ads/tareas-v2.ts`): confianza, nivel, prioridad y una causa por tarea. De ahí leen las listas y los contadores del menú.
- **Una sola pieza visual** (`ads/_ui/`) para tareas, avisos, cifras y tablas.
- **Menú por contexto** (`ads/_navigation/`): agencia o cuenta. Plegado en móvil. Las direcciones antiguas redirigen.
- **Retirada** la vista «Hoy» anterior. Sus pruebas vigilan ahora la pantalla que se usa.

## Migraciones aplicadas

Solo en la base sintética de la vista previa. Pendiente en producción, aditiva: `0123_ads_account_type.sql`.

```sql
ALTER TABLE ads_accounts ADD COLUMN account_type varchar(10),
 ADD CONSTRAINT ads_accounts_account_type_check CHECK (account_type IS NULL OR account_type IN ('contactos','tienda'));
```

## Decisiones técnicas tomadas en auto mode

Todas son provisionales hasta que Enric las confirme.

- **Permisos en servidor:** cerrar el mes, pactar el objetivo y anotar la exclusión de una familia de búsquedas pasan de `edit` a `admin`. Afecta a quien sea editor.
- **Reparto de niveles** (`PERFIL`): qué puede hacer sola una persona junior, qué va con revisión y qué es solo del responsable.
- **Familias de búsquedas:** mínimo 30 clics, 5 € y 1,5 veces la media para proponer una exclusión.
- **Aviso general:** cuando el mismo problema afecta al 60 % de las cuentas y al menos a cinco.
- **Previsión del mes:** una sola fórmula, en `lib/ads/prevision-mes.ts`. La decisión D3 (§11.6) sigue abierta.
- **Sospechas:** una tarea por comprobar no afirma la sospecha; el porqué va en condicional o dice que hoy no se ha podido comprobar.
- **Marcas de la Revisión:** se guardan solo en el navegador.

## Revisiones

Construye Opus 5.6. Los fallos se arreglan antes de pedir otra vuelta.

| Revisor | Versión | Dictamen |
|---|---|---|
| `revisor-codigo` (Sonnet 5.6) | `d79fb191` | BLOQUEAR: un fallo alto en «Por qué cambia» con cero resultados previos. Arreglado en `95bf0ef3` |
| `auditor-ux` (Fable 5.2) | `d79fb191` | BLOQUEAR: una sospecha contada como hecho. Arreglado en la tanda siguiente |

| `revisor-codigo` | `eac3cd6a` | APROBAR CON CAMBIOS; hechos |
| `auditor-ux` | `eac3cd6a` | BLOQUEAR: un desvío del mes salía como «gasto al día». Arreglado en `61d8f758` |
| `revisor-codigo`, tareas y familias | `61d8f758` | APROBAR CON CAMBIOS; hechos salvo dos apuntados |
| `revisor-codigo`, cálculos | `61d8f758` | APROBAR CON CAMBIOS; hechos |
| `revisor-codigo`, dictamen final | `af9886ae..bd2a6ab7` | APROBAR CON CAMBIOS; lo que queda, en pendientes |
| `auditor-ux`, dictamen final | `bd2a6ab7` | APROBAR |

**Pruebas sobre `bd2a6ab7`:** 4.876 bien, 218 omitidas, 0 fallos; 14 aisladas del mes; tipos sin errores; Mapa Visual correcto (sin cambios de proceso); compilación de producción correcta.

**Al pasar las pruebas oficiales tras fusionar:** la primera pasada falló porque la base local no tenía la migración `0123` (copia en `backups/backup_pre_ads_account_type_20261223.sql` y aplicada). La segunda dejó un fallo en `tests/ads-v2-pantallas-a.test.ts`: cogía «el primer» aviso de cambios sin fijar cuál, y a veces era el de Google. Ahora busca el que siembra. Solo cambia la prueba; el dictamen de ese cambio queda en el registro de `brain.py`.

**Navegador, con datos inventados:** 45 páginas de Ads sin error como responsable; repaso como editor y como lector; móvil de 398 px sin desbordes; responder y deshacer, con el contador del menú.

## Incidente en la vista previa

Al servir la versión compilada quité el modo aislado y arrancó el proceso de fondo de Telegram dentro de la vista previa. Estaba en una red interna sin salida y su base sintética no tiene bots, tokens ni claves. Lo paré, lo comprobé y ahora `compilar.sh` desactiva esos procesos en la copia compilada; sin esa marca, no se sirve.

## Qué verificar manualmente

- Mi día: responder una tarea y deshacerlo.
- Qué hacer de una cuenta: elegir otra tarea sin perder el menú de la cuenta.
- Búsquedas: «No excluir» y deshacer.
- Por qué cambia: las tres cifras.
- Informe: guardar un borrador. No se envía nada.
- Lo mismo con el móvil y con una cuenta de editor.

## Pendientes detectados

De Enric:

- Etiqueta «Vistas técnicas» en `components/app-shell/nav.ts`: el menú y el título dicen «Técnicas y ensayos». Ese archivo pide su aprobación. La rama ya le añadió los nombres de las pantallas nuevas (`a328465c`); también tiene que darlo por bueno.
- Las decisiones provisionales de arriba.

De la siguiente tanda:

- Un objetivo se pacta por cliente. Si tiene una tienda y una cuenta de contactos, solo se avisa; la comparación sigue.
- Mes: con menos de una semana dice «aún es pronto», pero sigue enseñando la proyección.
- Textos de tienda: «leads» en las señales de baja y «cada uno» en el informe.
- La copia del objetivo dice que falta restar la cuota aunque no la haya.
- Un aviso de página caída se cierra si su dirección deja de ser comprobable.
- Rendimiento: si falla un nivel de la descarga, los demás dicen «sin descargar» sin motivo.
- La bandeja «Para ti» (versión anterior) rotula todos los importes como «al día».
- Pasar un objetivo, un cierre o un alta al responsable exige ampliar una restricción de la base. Hoy Objetivo ofrece copiar el texto.
- `decideAdsTermsAction` y `approveAdsTermGroupAction` piden `edit`. Ya era así en producción y solo anotan.
- `hoy-franja.tsx` y `bandeja-index.tsx` se quedan sin pantalla que los use.
- Algunas vistas superan las 150 palabras; viene del diseño de referencia.
- Las tablas de 860 px se desplazan en horizontal en móvil.
