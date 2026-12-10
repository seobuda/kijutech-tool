import Link from 'next/link';
import { Button } from '@/components/ui/button';

// H-03 a) (pruebas de usabilidad del 11 dic): «Ir a Ajustes ClickUp» lleva a una pantalla que exige administración.
// A quien no lo es, el botón le devolvía al inicio sin explicación: se le dice a quién pedírselo.
// El permiso lo decide el servidor (checkPermission('admin')) y llega aquí como `isAdmin`.
export function ClickUpAdminAction({
  isAdmin,
  askText = 'Pide a un administrador que conecte ClickUp.'
}: {
  isAdmin: boolean;
  askText?: string;
}) {
  if (!isAdmin) return <p className="text-sm text-muted-foreground">{askText}</p>;
  return (
    <Button asChild className="bg-brand text-white hover:bg-brand/90">
      <Link href="/dashboard/operaciones/ajustes">Ir a Ajustes ClickUp</Link>
    </Button>
  );
}
