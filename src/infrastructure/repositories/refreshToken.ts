import type { RefreshToken } from '@prisma/client';

import type {
  CreateRefreshTokenData,
  IRefreshTokenRepository,
  RefreshTokenEntity,
} from '../../domain/repositories/IRefreshTokenRepository';
import type { PrismaTransactionClient } from '../../utils/transaction';
import { prisma } from '../prisma';

function mapRefreshToken(row: RefreshToken): RefreshTokenEntity {
  return {
    id: row.id,
    tokenHash: row.tokenHash,
    userId: row.userId,
    adminUserId: row.adminUserId,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export class RefreshTokenRepository implements IRefreshTokenRepository {
  async create(
    data: CreateRefreshTokenData,
    tx?: PrismaTransactionClient,
  ): Promise<RefreshTokenEntity> {
    const row = await (tx ?? prisma).refreshToken.create({
      data: {
        tokenHash: data.tokenHash,
        userId: data.userId ?? null,
        adminUserId: data.adminUserId ?? null,
        expiresAt: data.expiresAt,
      },
    });
    return mapRefreshToken(row);
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenEntity | null> {
    const row = await prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    return row ? mapRefreshToken(row) : null;
  }

  async revoke(id: string, tx?: PrismaTransactionClient): Promise<boolean> {
    const { count } = await (tx ?? prisma).refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
