import { AdminRole, AdminStatus as PrismaAdminStatus, AdminUser } from '@prisma/client';

import type {
  CreateAdminRoleData,
  CreateAdminUserData,
  IAdminRbacRepository,
  UpdateAdminRoleData,
  UpdateAdminUserData,
} from '../../domain/repositories/IAdminRbacRepository';
import type {
  AdminRoleEntity,
  AdminStatus,
  AdminUserEntity,
  SafeAdminUser,
} from '../../domain/types/rbac';
import { fromPrismaStore, toPrismaStore } from '../../utils/store';
import { prisma } from '../prisma';

function mapRole(
  row: AdminRole & { _count?: { users: number } },
): AdminRoleEntity {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: row.permissions,
    ...(row._count !== undefined ? { userCount: row._count.users } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapAdminUser(
  row: AdminUser & { role: AdminRole },
): AdminUserEntity {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.passwordHash,
    avatar: row.avatar,
    roleId: row.roleId,
    role: mapRole(row.role),
    status: row.status as AdminStatus,
    allowedStores: (row.allowedStores ?? []).map(fromPrismaStore),
    lastLogin: row.lastLogin,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSafeAdmin(row: AdminUser & { role: AdminRole }): SafeAdminUser {
  const { passwordHash: _passwordHash, ...safe } = mapAdminUser(row);
  return safe;
}

export class AdminRbacRepository implements IAdminRbacRepository {
  async findAllRoles(): Promise<AdminRoleEntity[]> {
    const rows = await prisma.adminRole.findMany({
      include: { _count: { select: { users: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapRole);
  }

  async findRoleById(id: string): Promise<AdminRoleEntity | null> {
    const row = await prisma.adminRole.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    return row ? mapRole(row) : null;
  }

  async findRoleByName(name: string): Promise<AdminRoleEntity | null> {
    const row = await prisma.adminRole.findUnique({ where: { name } });
    return row ? mapRole(row) : null;
  }

  async createRole(data: CreateAdminRoleData): Promise<AdminRoleEntity> {
    const row = await prisma.adminRole.create({
      data: {
        name: data.name,
        description: data.description ?? null,
        permissions: data.permissions,
      },
      include: { _count: { select: { users: true } } },
    });
    return mapRole(row);
  }

  async updateRole(
    id: string,
    data: UpdateAdminRoleData,
  ): Promise<AdminRoleEntity> {
    const row = await prisma.adminRole.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined
          ? { description: data.description }
          : {}),
        ...(data.permissions !== undefined
          ? { permissions: data.permissions }
          : {}),
      },
      include: { _count: { select: { users: true } } },
    });
    return mapRole(row);
  }

  async findAllUsers(): Promise<SafeAdminUser[]> {
    const rows = await prisma.adminUser.findMany({
      include: { role: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toSafeAdmin);
  }

  async findUserById(id: string): Promise<AdminUserEntity | null> {
    const row = await prisma.adminUser.findUnique({
      where: { id },
      include: { role: true },
    });
    return row ? mapAdminUser(row) : null;
  }

  async findUserByEmail(email: string): Promise<AdminUserEntity | null> {
    const row = await prisma.adminUser.findUnique({
      where: { email },
      include: { role: true },
    });
    return row ? mapAdminUser(row) : null;
  }

  async createUser(data: CreateAdminUserData): Promise<SafeAdminUser> {
    const row = await prisma.adminUser.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        avatar: data.avatar ?? null,
        roleId: data.roleId,
        status: (data.status as PrismaAdminStatus) ?? PrismaAdminStatus.ACTIVE,
        allowedStores: (data.allowedStores ?? []).map(toPrismaStore),
      },
      include: { role: true },
    });
    return toSafeAdmin(row);
  }

  async updateUser(
    id: string,
    data: UpdateAdminUserData,
  ): Promise<SafeAdminUser> {
    const row = await prisma.adminUser.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
        ...(data.roleId !== undefined ? { roleId: data.roleId } : {}),
        ...(data.status !== undefined
          ? { status: data.status as PrismaAdminStatus }
          : {}),
        ...(data.allowedStores !== undefined
          ? { allowedStores: data.allowedStores.map(toPrismaStore) }
          : {}),
      },
      include: { role: true },
    });
    return toSafeAdmin(row);
  }

  async updateLastLogin(id: string): Promise<void> {
    await prisma.adminUser.update({
      where: { id },
      data: { lastLogin: new Date() },
    });
  }

  async deleteUser(id: string): Promise<void> {
    await prisma.adminUser.delete({ where: { id } });
  }
}
