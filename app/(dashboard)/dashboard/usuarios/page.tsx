import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { roles, userRoles, users } from '@/lib/db/schema';
import { requirePagePermission } from '@/lib/auth/permissions';
import { LegalFooter } from '@/components/legal-footer';
import { CambiarRol } from './cambiar-rol';
import { ROLES } from './roles';
import { CrearUsuarioForm } from './crear-usuario-form';

export const dynamic = 'force-dynamic';

export default async function UsuariosPage() {
  const admin = await requirePagePermission('users');

  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, role: roles.name })
    .from(users)
    .leftJoin(userRoles, and(eq(userRoles.userId, users.id), isNull(userRoles.projectId)))
    .leftJoin(roles, eq(userRoles.roleId, roles.id))
    .where(and(eq(users.tenantId, admin.tenantId), isNull(users.deletedAt)))
    .orderBy(users.id);

  return (
    <section className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8 space-y-8">
      <div>
        <h1 className="text-lg lg:text-2xl font-medium">Usuarios</h1>
        <p className="text-sm text-muted-foreground">
          No hay registro público: los usuarios los da de alta un super admin.
        </p>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-medium">Usuarios de la cuenta</h2>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">Correo</th>
                <th className="px-3 py-2">Rol</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="px-3 py-2">{u.name ?? '—'}</td>
                  <td className="px-3 py-2">{u.email}</td>
                  <td className="px-3 py-2">{u.id === admin.id ? (ROLES.find((r) => r.value === u.role)?.label.split(' (')[0] ?? u.role) : <CambiarRol key={u.role} userId={u.id} nombre={u.name ?? u.email} rol={u.role} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-medium">Nuevo usuario</h2>
        <CrearUsuarioForm />
        <LegalFooter />
      </div>
    </section>
  );
}
