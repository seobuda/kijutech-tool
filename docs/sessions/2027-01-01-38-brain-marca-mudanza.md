# Cambiar la dirección de una página
**Fecha:** 2027-01-01  
**Rama:** feature/marca-h-mudanza  
**Commit:** 67285c2f46b1931ab6282aa2ab7961b2d2c0f9fb

## Qué se construyó
Encargo BRAIN-MARCA, tanda H (segunda parte), base `386bc0a0`. Construye Opus 5.6.

- **Plugin 2.4.0** (`class-v24-mudanza.php`): la operación `contenido.mudar` cambia la dirección y pone la redirección, las dos o ninguna. Si Redirection o Rank Math ya la han puesto, vale la suya. Al deshacer no queda ninguna.
- **Habilidad `mudar`** (`lib/web/habilidades/tecnico/mudar/`): sin IA. Cambia la dirección, corrige los enlaces de hasta 20 páginas y comprueba desde fuera las dos direcciones. En prueba: solo en las webs de prueba.
- **El rastro de las direcciones** (`lib/core/page-moves.ts`): Brain apunta que la antigua y la nueva son la misma página.
- **Lo que SEO tiene guardado** (`lib/seo/paginas/mudar.ts`): mapa de contenidos, artículos, páginas clave, temas, arreglos y ensayos pasan a la dirección de ahora, y vuelven si se deshace.
- **Pantalla:** Contenidos → Páginas → Corregir, para quien dirige SEO.
- **Search Console se une solo al proyecto** al añadirlo a la ficha (`unirSearchConsole`). En MuyNoni se había quedado sin unir y el proyecto no tenía datos.
- **Cuota de visibilidad:** salía 136 % porque una web repetida en los diez primeros contaba dos veces.

- **Tras la primera revisión** (`revisor-codigo`, BLOQUEAR sobre `657262ac`): «Repetir con mi indicación» avisa de que la página ha vuelto; si un enlace no se puede devolver, el trabajo lo dice; una mudanza que se deshizo al publicar no deja rastro.
- **Tras la auditoría** (`auditor-ux`, aprobada): se dice que la antigua lleva a la nueva, en el formulario y en el trabajo, y el formulario enseña cómo quedará la dirección.

## Migraciones aplicadas
`0132_mudanzas.sql`, aditiva. En local, con copia previa en `backups/backup_pre_mudanzas_20270101.sql`.

```sql
-- Direcciones que han cambiado con Brain: la antigua y la nueva son la misma página (1 ene 2027).
CREATE TABLE IF NOT EXISTS "project_page_moves" (
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
	"project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
	"from_key" text NOT NULL,
	"from_url" text NOT NULL,
	"to_url" text NOT NULL,
	"moved_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "project_page_moves_pk" PRIMARY KEY("project_id","from_key")
);
```

## Decisiones técnicas tomadas en auto mode
- **Una tabla para el rastro.** Search Console y el último rastreo siguen hablando de la antigua durante semanas. Sin el rastro, la página recién mudada parecería nueva y sin visitas, y podría salir como «retirar». Alternativas: cambiar el rastreo guardado (falsea la historia) o volver a leer la web (no arregla los clics).
- **Lo que se mide guarda las dos direcciones:** los clics de antes están en la antigua y los de después en la nueva.
- **Para en páginas de gracias:** la medición de contactos puede reconocerlas por su dirección.
- **Los anuncios no se miran:** SEO no consulta Google Ads. La pantalla avisa de cambiarlo allí.

## Qué verificar manualmente
- Contenidos → Páginas → Corregir en una web de prueba: escribir otro final y pulsar «Preparar el cambio».

## Pendientes detectados
- Prueba real en muynoni.com: diez direcciones, diez redirecciones y ninguna cadena, y deshacer.
- Sin verificar: si la caché sirve la antigua sin pasar por la redirección; Elementor y Divi con enlaces guardados por identificador; WPML y Polylang reales.
- Una dirección principal (canonical) puesta a mano no se cambia sola: se avisa.
- Pruebas del plugin: 923 y 1.243 bien en los WordPress de ensayo.
