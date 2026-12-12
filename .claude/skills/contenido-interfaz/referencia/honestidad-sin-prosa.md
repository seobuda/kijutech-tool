# Honestidad del dato sin prosa

Las reglas de honestidad no cambian (`docs/PLAN-UX-SEO.md` §3, `PATRONES-UI-ADS.md` PA-06). Cambia el vehículo: **estado
visual + una o dos palabras**, y la explicación **una vez** por pantalla, en el «(?)» de la leyenda o en la Ayuda.

| Situación | Antes (frase) | Ahora (estado) | Dónde va la explicación |
|---|---|---|---|
| Regla sin poder comprobarse | «…no se sabe si la medición funciona; eso no es todo bien» | Punto gris + «sin comprobar» (nunca verde), recuento en la leyenda | «(?)» de la leyenda de Vigilancia / Salud |
| Datos que no llegan a hoy | «La última descarga buena de este detalle llega hasta el 10 dic.» en cada tarjeta | Una vez en la cabecera: «Datos hasta el 10 dic». Solo si un bloque va por detrás: insignia «hasta el 8 dic» | «(?)» de la cabecera |
| Últimos días incompletos | «sin los 2 últimos, que aún reciben conversiones» | El periodo pintado «12 nov – 9 dic» en el selector o en la cabecera del bloque | «(?)» del selector de periodo |
| Pocos datos | «Con menos de 10 conversiones el porcentaje engañaría…» | La cifra en unidades: «▲ 3 (9 → 12)» | «(?)» del bloque, una vez |
| Estimación o proyección | «la proyección puede moverse porque faltan días» | Etiqueta «Proyección» o «≈ 3.775 €» | «(?)» de la cifra |
| Simulado | Párrafos de aviso | Banda «SIMULADO» (PA-03), una línea | — |
| Sin comparación posible | «Sin comparación: 27 cuentas con días sin datos en alguno de los dos periodos.» bajo cada cifra | Guion en el delta («—») y una sola nota en la cabecera de la tira | «(?)» de la tira |
| Algo apagado a propósito (modo sombra) | Banda roja de 2 líneas en cada visita | **Una línea** con icono y enlace a Ajustes («Avisos apagados: nadie recibe Telegram · Ajustes»). Es un aviso de seguridad operativa: rebajarlo a insignia es **decisión de Enric** | Ajustes |

**Regla de color:** gris = sin comprobar o sin dato; verde solo para «bien comprobado»; naranja = vigilar; rojo = actuar.
El color nunca va solo: icono o palabra. Lo que va bien no necesita indicador (gestión por excepción): basta el recuento.
