# ADS-65 · Jornada del piloto, 18 de diciembre de 2026

## Alcance

La base publicada es 7105fb95, comprobada con 119 migraciones y 16 escenarios de despliegue. Esta entrega parte de 447e0109 en codex/brain-autonomo y se mantiene en local. Solo se usa Brain-LAB con red privada de Docker sin acceso externo. La sesión OAuth del contenedor temporal expiró. No se han activado integraciones, campañas ni envíos a terceros.

El selector 50-50 reparte fases. Claude Opus aportó los módulos de prioridad, controles, calidad comercial, supervisión y formulario de revisión y sus pruebas por el canal aislado ADS-65 (112 a 128, pares). Codex integró las lecturas, permisos, controles diarios y vistas, corrigió el umbral exacto del 20 %, añadió pruebas de integración y revisó la entrega. La división por fases no mide tokens ni horas.

## Recorrido

1. Google Ads → Hoy conserva los grupos y el corte del parte. Dentro del grupo se priorizan gravedad, vencimiento, medición o destino, falta de respuesta y antigüedad. Solo se comparan importes de la misma divisa y calidad. El dinero en riesgo no se cuenta como ahorro.
2. En la vista general, administración ve en Actividad las excepciones y el acceso al caso. Con «Solo lo mío» se oculta la supervisión del conjunto. Las excepciones son señales para revisar, no calificaciones de personas.
3. En Planificación las propuestas con correspondencia explícita abren la práctica de ejemplo adecuada. Se mantienen los permisos de edición. Ningún ejemplo usa el presupuesto del cliente.
4. La pasada diaria existente procesa resultados en espera, de cuentas seguidas del modo actual. Calcula puntos de 1, 7, 14 y 30 días completos posteriores, excluye el día del cambio y compara con igual duración anterior. El detalle se calcula también bajo demanda en Resultados para cambios de los últimos 90 días. Quedan fuera los experimentos que ya tienen control propio.
5. Con al menos 7 días y 10 conversiones por periodo, una subida de CPA desde el 20 % sugiere revisión. También cuando se pasa de 10 o más conversiones a cero con gasto al menos igual al inicial positivo. Son criterios iniciales, no una prueba causal. La señal provisional caduca en 48 horas, se retira al mejorar y jamás escribe en Google. Si una cuenta falla, el siguiente trabajo reintenta la pasada.
6. Las mediciones futuras aparecen en En espera. Los retrasos, revisiones desfavorables, señales tempranas y carencias de datos se consultan en Hoy. Solo administración y piloto titular o suplente con permiso de edición pueden registrar una nota interna para un resultado definitivo desfavorable o sin datos. Se guarda una sola vez, sin sobrescribir el veredicto. Los resultados se recuperan por organización, cuenta e ID aunque queden fuera de las 500 filas más recientes.
7. Calidad tras el cambio usa solo contactos atribuidos a la cuenta y cliente, con permiso, consentimiento y vigencia. Se excluyen pruebas y supresiones. Los costes requieren 10 marcados y 60 % de cobertura. Los hitos particulares de cada cliente se consultan en su embudo. El coste por venta registrada refleja únicamente ventas conocidas hasta el momento.
8. La memoria de 365 días se calcula por organización y modo, sobre cuentas seguidas, sin incluir fechas futuras. Se ha eliminado el límite de pantalla de 500 filas de este cálculo.

## Comprobaciones y límites

- TypeScript del alcance y mapa visual. Pruebas sobre una base desechable del laboratorio migrada desde cero, con datos ficticios. Incluyen concurrencia de notas, cambio de organización, cuenta ajena, cobertura incompleta, aislamiento de la memoria, exclusión de contactos sin consentimiento, caducidad de señales y retirada al corregirse el coste.
- Renderizado de los 65 accesos de práctica con React en servidor. La revisión de código y la de UX son estáticas. Quedan pendientes el navegador autenticado a 390, 1024 y 1440 px, el foco y el desplazamiento. Windows bloqueado y laboratorio OAuth caducado. Para reanudar, crear un nuevo entorno aislado con la configuración del proyecto y verificar el recibo ya registrado antes de cualquier ensayo.
- Las 18 validaciones anteriores en Google no aplicaron cambios. Las 65 prácticas no son 65 mutaciones reales. Continúan los límites del [registro de cobertura](2026-12-18-ads-cobertura.md). No se acredita la eficacia de un gestor sin observar una jornada real ni las revisiones posteriores. Los campos del CRM se simularon y no se conectaron formularios.
La batería final de Google Ads, auditoría de permisos y arquitectura pasó 2.379 pruebas en 131 archivos. La revisión de UX y código aprobó los ajustes finales.
