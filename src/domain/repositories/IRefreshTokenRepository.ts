import type { PrismaTransactionClient } from '../../utils/transaction';

export interface RefreshTokenEntity {
  id: string;
  tokenHash: string;
  userId: string | null;
  adminUserId: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateRefreshTokenData {
  tokenHash: string;
  userId?: string | null;
  adminUserId?: string | null;
  expiresAt: Date;
}

export interface IRefreshTokenRepository {
  create(
    data: CreateRefreshTokenData,
    tx?: PrismaTransactionClient,
  ): Promise<RefreshTokenEntity>;
  findByHash(tokenHash: string): Promise<RefreshTokenEntity | null>;
  /** Revokes a live token. False when it was already revoked. */
  revoke(id: string, tx?: PrismaTransactionClient): Promise<boolean>;
  /** Signs a customer out on every device. */
  revokeAllForUser(userId: string): Promise<void>;
}
