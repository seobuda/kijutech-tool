import { notFound } from 'next/navigation';

// Una dirección del panel que no existe: responde «no encontrada» con la columna (dashboard/not-found.tsx), no la página general sin menú.
export default function UnknownDashboardPage() {
  notFound();
}
