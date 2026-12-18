const GENERIC = 'Revisa la evidencia disponible y la calidad de la medición. Escala la decisión a una persona responsable porque no hay guía específica.';

// Orientación de revisión humana. No ejecuta cambios ni presupone permisos.
export function reviewGuide(key: unknown): string {
  if (typeof key !== 'string') return GENERIC;
  switch (key) {
    case 'objetivo_realista':
      return 'Revisa el CPA real frente al objetivo y su evolución tras cambiarlo. Escala el ajuste a dirección porque condiciona volumen y presupuesto.';
    case 'ampliar_servicio':
      return 'Comprueba capacidad confirmada y búsquedas relevantes nuevas. Escala la ampliación a dirección porque compromete servicio, zona y gasto.';
    case 'cartera_comun':
      return 'Revisa qué campañas comparten la estrategia de cartera y sus resultados. Escala cualquier cambio a dirección porque afecta a varias campañas.';
    case 'marca_cuota_tope':
      return 'Revisa cuota de impresiones de marca, competencia y coste por clic. Escala el tope al responsable porque puede ceder tráfico propio.';
    case 'prueba_marca':
      return 'Revisa términos de marca, solapamiento con genéricas y conversiones cualificadas. Escala la prueba a dirección porque implica gasto y medición separada.';
    case 'prueba_reduccion_seo':
      return 'Contrasta tráfico orgánico y de pago en los mismos términos. Escala la prueba a dirección porque podría perder demanda difícil de recuperar.';
    case 'ajuste_dispositivo':
      return 'Revisa conversiones cualificadas y coste por dispositivo con muestra suficiente. Escala el ajuste al responsable porque cambia el reparto de pujas.';
    default:
      return GENERIC;
  }
}
