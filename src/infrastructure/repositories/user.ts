import { User, UserRole as PrismaUserRole } from '@prisma/client';

import type {
  CreateUserData,
  IUserRepository,
  UpdateUserProfileData,
  UserEntity,
} from '../../domain/repositories/IUserRepository';
import type { CustomerProfile } from '../../domain/types/account';
import type { UserRole } from '../../domain/types/catalog';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

function mapUser(row: User): UserEntity {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    avatar: row.avatar,
    passwordHash: row.passwordHash,
    role: row.role as UserRole,
    status: row.status,
    emailVerifiedAt: row.emailVerifiedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapProfile(row: User): CustomerProfile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatar: row.avatar,
    role: row.role as UserRole,
    emailVerified: row.emailVerifiedAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class UserRepository implements IUserRepository {
  async findByEmail(email: string): Promise<UserEntity | null> {
    const row = await prisma.user.findUnique({ where: { email } });
    return row ? mapUser(row) : null;
  }

  async findById(id: string): Promise<UserEntity | null> {
    const row = await prisma.user.findUnique({ where: { id } });
    return row ? mapUser(row) : null;
  }

  async findProfileById(id: string): Promise<CustomerProfile | null> {
    const row = await prisma.user.findUnique({ where: { id } });
    return row ? mapProfile(row) : null;
  }

  async create(
    data: CreateUserData,
    tx?: PrismaTransactionClient,
  ): Promise<UserEntity> {
    const row = await (tx ?? prisma).user.create({
      data: {
        email: data.email,
        name: data.name ?? null,
        phone: data.phone ?? null,
        passwordHash: data.passwordHash,
        role: (data.role as PrismaUserRole) ?? PrismaUserRole.USER,
      },
    });
    return mapUser(row);
  }

  async updateProfile(
    id: string,
    data: UpdateUserProfileData,
  ): Promise<CustomerProfile> {
    const row = await prisma.user.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
      },
    });
    return mapProfile(row);
  }

  async setResetToken(
    id: string,
    hashedToken: string,
    expiresAt: Date,
  ): Promise<void> {
    await prisma.user.update({
      where: { id },
      data: {
        resetToken: hashedToken,
        resetExpires: expiresAt,
      },
    });
  }

  async findByValidResetToken(
    hashedToken: string,
    now: Date,
  ): Promise<UserEntity | null> {
    const row = await prisma.user.findFirst({
      where: {
        resetToken: hashedToken,
        resetExpires: { gt: now },
      },
    });
    return row ? mapUser(row) : null;
  }

  async clearResetTokenAndSetPassword(
    id: string,
    hashedToken: string,
    passwordHash: string,
  ): Promise<boolean> {
    const { count } = await prisma.user.updateMany({
      where: { id, resetToken: hashedToken },
      data: {
        passwordHash,
        resetToken: null,
        resetExpires: null,
      },
    });
    return count === 1;
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    await prisma.user.update({
      where: { id },
      data: { passwordHash, resetToken: null, resetExpires: null },
    });
  }

  async setVerifyToken(id: string, hashedToken: string, expiresAt: Date): Promise<void> {
    await prisma.user.update({
      where: { id },
      data: { verifyToken: hashedToken, verifyExpires: expiresAt },
    });
  }

  async verifyEmail(hashedToken: string, now: Date): Promise<boolean> {
    const { count } = await prisma.user.updateMany({
      where: { verifyToken: hashedToken, verifyExpires: { gt: now } },
      data: { emailVerifiedAt: now, verifyToken: null, verifyExpires: null },
    });
    return count === 1;
  }
}
