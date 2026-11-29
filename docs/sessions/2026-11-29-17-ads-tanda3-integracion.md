# Google Ads: tanda 3 «Que no falle ni calle», con Fable 5.2 de consultor
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda3 (desde main 8c1b4001)  
**Commit:** 0a79cc8a

## Qué se construyó
Sesión de coordinación. Cada lote tiene su documento de sesión: `2026-11-29-14-ads-cupo-descarga.md`,
`-14-ads-avisos-llegan.md`, `-15-ads-t3-encender.md`, `-16-ads-t3-calibracion.md` y `-16-ads-lote35-bloqueantes.md`.

- **Cuatro lotes paralelos:**
  - 3A, cupo y descarga;
  - 3B, avisos que llegan bien;
  - 3C, calibración de 90 días y medición;
  - 3D, festivos, guardas de la parada y G3.
- **Integración en `feature/ads-fable-tanda3`:**
  - 3A y 3B salieron de la tanda 2 sin las correcciones, y el revisor confirmó que no chocan con ellas.
  - Conflictos resueltos en el diseño técnico, el Mapa Visual (cerrando el objeto entre los nodos de 3D y 3C) y Ajustes (cupo y
    calibración a la vez).
- **Revisor de código: aprobar con cambios.** Su punto medio, la causa común que juntaba lo rebajado a propósito (la parada
  tras un festivo, que habría dado un aviso urgente falso el día después de un festivo nacional), se arregló en a0a686de, con
  su prueba.
- **`docs/ads/REVISION-FABLE-TANDA3.md`:**
  - Veredicto: «listo para conectar 2 cuentas en sombra, con 4 bloqueantes».
  - Hace la lista de lo que es solo de Enric y propone un orden.
  - El lote 3.5 resolvió los cuatro bloqueantes y los cuatro «si cabe»:
    - B1: la repetición cuenta la escalada;
    - B2: «crítico» con 2-3 cuentas y los códigos reales de credencial;
    - B3: el parte con el cupo de ayer y el día completo;
    - B4: la regla 15 cada hora sin cola;
    - el límite de «ruidosa» con su cota;
    - el retraso de las subidas;
    - el parte en sombra con cifras;
    - la segunda cuenta de la sonda.
- **`docs/ESTADO.md`:** §6.85, cabecera, §10 (diario 0095), §16 y §18. El Mapa Visual lo actualizó cada lote y
  `check-architecture-map` pasa.

## Migraciones aplicadas
`0095_ads_cupo_clases.sql`: `ALTER TABLE ads_api_usage ADD COLUMN IF NOT EXISTS by_kind jsonb DEFAULT '{}' NOT NULL`, aditiva
e idempotente. Diario: idx 95, `when` 1799500000000. Antes se hizo una copia de la base local y se aplicó dos veces.

## Decisiones técnicas tomadas en auto mode
- La tanda 4 (pantallas) se adelantó en paralelo mientras se revisaba la tanda 3, porque no toca reglas.
- Se aceptan sin cambiar las decisiones de los lotes que Fable da por buenas:
  - los techos 60/85/100;
  - las tres pasadas de métricas;
  - las 300 operaciones del histórico;
  - el umbral de la causa común;
  - el juez sigue con la medición inflada (su M7, en contra de lo que pedí al encargar el lote).
- **Un error de credencial global en una sola cuenta ya cuenta como global** (decisión del lote 3.5): un token revocado aparece
  primero en una cuenta y afecta a todas.
- **Despliegue:** sin R4 (cola del núcleo, pendiente de Enric) no se despliega de 06:15 a 07:00 ni de 09:15 a 12:15.

## Qué verificar manualmente
- **Ajustes de Google Ads:**
  - «Cupo de operaciones de hoy»;
  - «Calibración», que en simulado da veredictos;
  - la sonda con el selector de la segunda cuenta.
- **El parte del dueño en modo sombra:** debe llegar con la línea de estado y las cifras de las últimas 24 h.
- **Un festivo autonómico:** con la ficha de un cliente con código postal de Cataluña, el 24 de junio sale como festivo en su
  calendario.

## Pendientes detectados
- **Lo que es solo de Enric y lo de E1-E9:** en `docs/ESTADO.md` §16 y en la revisión de Fable.
- **La base de pruebas compartida con la app local, cuyo planificador corre con la imagen anterior,** provoca fallos
  intermitentes. En esta integración fallaron `ads-auditoria` (5) y `ads-terminos` en la batería completa mientras otro lote
  usaba la base; solas pasan. Conviene una base de pruebas aislada o parar el planificador local durante las pruebas.
- **Calibración:** pasa a tabla propia antes de las 25 cuentas. Con 2 cuentas no puede salir «lista».
- **Menores aceptados del revisor:** marcas de calibración no atómicas y la repetición síncrona.
