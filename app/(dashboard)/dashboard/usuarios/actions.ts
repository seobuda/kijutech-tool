'use server';

import { z } from 'zod';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/drizzle';
import { roles, userRoles, users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/session';
import { ROLE_NAMES } from '@/lib/auth/permissions';
import { validatedActionWithUser } from '@/lib/auth/middleware';

const createUserSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(100),
  email: z.string().trim().toLowerCase().email('Correo no válido').max(255),
  password: z.string().min(12, 'La contraseña debe tener al menos 12 caracteres').max(100),
  role: z.enum(ROLE_NAMES as [string, ...string[]], { message: 'Rol no válido' })
});

// Solo super_admin (se comprueba en el servidor dentro de validatedActionWithUser). El usuario
// nuevo nace en la misma cuenta (tenant) que quien lo crea: la cuenta nunca se elige desde el formulario.
export const createUserAction = validatedActionWithUser(
  createUserSchema,
  async (data, _formData, admin) => {
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, data.email)) // sin distinguir mayúsculas, como el login (S4)
      .limit(1);
    if (existing) return { error: 'Ya existe un usuario con ese correo', name: data.name, email: data.email };

    const [role] = await db.select().from(roles).where(eq(roles.name, data.role)).limit(1);
    if (!role) return { error: 'Rol no válido', name: data.name, email: data.email };

    const passwordHash = await hashPassword(data.password);
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ tenantId: admin.tenantId, name: data.name, email: data.email, passwordHash, role: 'member' })
        .returning({ id: users.id });
      await tx.insert(userRoles).values({ userId: created.id, roleId: role.id });
    });

    revalidatePath('/dashboard/usuarios');
    return { success: `Usuario ${data.email} creado con el rol ${data.role}.` };
  },
  'users'
);

const changeRoleSchema = z.object({
  userId: z.coerce.number().int().positive(),
  role: z.enum(ROLE_NAMES as [string, ...string[]], { message: 'Rol no válido' })
});

/** Cambiar el rol de alguien de la cuenta (30 dic 2026). Solo super_admin, y nunca el suyo: nadie se queda sin quien mande. */
export const changeRoleAction = validatedActionWithUser(
  changeRoleSchema,
  async (data, _formData, admin) => {
    if (data.userId === admin.id) return { error: 'Tu propio rol lo cambia otro super admin.' };
    const [u] = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.id, data.userId), eq(users.tenantId, admin.tenantId), isNull(users.deletedAt))).limit(1);
    if (!u) return { error: 'Ese usuario no existe.' };
    const [role] = await db.select().from(roles).where(eq(roles.name, data.role)).limit(1);
    if (!role) return { error: 'Rol no válido' };
    await db.transaction(async (tx) => {
      await tx.delete(userRoles).where(and(eq(userRoles.userId, u.id), isNull(userRoles.projectId)));
      await tx.insert(userRoles).values({ userId: u.id, roleId: role.id });
    });
    revalidatePath('/dashboard/usuarios');
    return { success: `Guardado. ${u.name ?? u.email} lo verá al recargar.` };
  },
  'users'
);
