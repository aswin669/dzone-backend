import type { RefreshToken } from '@prisma/client';

import type {
  CreateRefreshTokenData,
  IRefreshTokenRepository,
  RefreshTokenEntity,
} from '../../domain/repositories/IRefreshTokenRepository';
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
  async create(data: CreateRefreshTokenData): Promise<RefreshTokenEntity> {
    const row = await prisma.refreshToken.create({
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

  async revoke(id: string): Promise<void> {
    await prisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }
}
