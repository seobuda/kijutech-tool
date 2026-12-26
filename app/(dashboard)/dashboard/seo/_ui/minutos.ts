// SEO v2 · tiempo en corto: «45 min», «1 h 30». Aparte para que lo usen piezas de servidor y de cliente.
export const minutos = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);
